import { Server as SocketIOServer, Socket } from "socket.io";
import { isValidObjectId } from "mongoose";
import User from "../modals/User";
import Conversation from "../modals/Conversation";
import { areBlocked, filterBlockedDirect } from "../utils/permissions";
import { assertRateLimit } from "../utils/rateLimit";

const STRICT_BASE64_RE = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

function isValidBase64Key(val: unknown, expectedByteLength = 32): boolean {
    if (typeof val !== "string") return false;
    const trimmed = val.trim();
    if (!trimmed || !STRICT_BASE64_RE.test(trimmed)) return false;
    try {
        return Buffer.from(trimmed, "base64").length === expectedByteLength;
    } catch {
        return false;
    }
}

function isValidMinBase64Length(val: unknown, minByteLength: number, maxByteLength = 4096): boolean {
    if (typeof val !== "string") return false;
    const trimmed = val.trim();
    if (!trimmed || trimmed.length > maxByteLength * 2 || !STRICT_BASE64_RE.test(trimmed)) return false;
    try {
        const len = Buffer.from(trimmed, "base64").length;
        return len >= minByteLength && len <= maxByteLength;
    } catch {
        return false;
    }
}

export function registerE2EEEvents(io: SocketIOServer, socket: Socket) {
    socket.on("e2ee:publishKey", async (data: {
        publicKey: string;
        keyVersion?: number;
        fingerprint?: string;
    }) => {
        try {
            const userId = socket.data.userId;
            if (!userId || !isValidBase64Key(data?.publicKey, 32)) {
                socket.emit("e2ee:publishKey", { success: false, msg: "Invalid E2EE public key" });
                return;
            }

            const keyVersion = typeof data.keyVersion === "number" && data.keyVersion >= 1
                ? Math.floor(data.keyVersion)
                : 1;
            const fingerprint = typeof data.fingerprint === "string"
                ? data.fingerprint.trim().slice(0, 128)
                : "";

            // Prevent accidental overwrites: only update if keyVersion is higher than existing,
            // or if no existing key exists (first-time setup)
            const existingUser = await User.findById(userId).select("e2eePublicKey e2eeKeyVersion e2eeKeyFingerprint").lean();
            if (existingUser?.e2eePublicKey && (existingUser.e2eeKeyVersion ?? 1) >= keyVersion) {
                // Key already exists with same or higher version - reject to prevent accidental overwrites
                socket.emit("e2ee:publishKey", {
                    success: false,
                    msg: "E2EE key already exists with equal or higher version. Use key rotation for updates.",
                    data: {
                        userId,
                        publicKey: existingUser.e2eePublicKey,
                        keyVersion: existingUser.e2eeKeyVersion,
                        fingerprint: existingUser.e2eeKeyFingerprint || "",
                    },
                });
                return;
            }

            await User.findByIdAndUpdate(userId, {
                $set: {
                    e2eePublicKey: data.publicKey.trim(),
                    e2eeKeyVersion: keyVersion,
                    e2eeKeyFingerprint: fingerprint,
                },
            });

            socket.emit("e2ee:publishKey", {
                success: true,
                data: { userId, publicKey: data.publicKey.trim(), keyVersion, fingerprint },
            });
        } catch (error) {
            console.log("e2ee:publishKey error:", error);
            socket.emit("e2ee:publishKey", { success: false, msg: "Failed to publish key" });
        }
    });

    socket.on("e2ee:getKeys", async (data: { userIds: string[] }) => {
        try {
            const rawIds = Array.isArray(data?.userIds) ? data.userIds : [];
            const uniqueIds = Array.from(new Set(rawIds.map(String)))
                .filter((id) => isValidObjectId(id))
                .slice(0, 100);

            if (uniqueIds.length === 0) {
                socket.emit("e2ee:getKeys", { success: true, data: {} });
                return;
            }

            const requesterId = socket.data.userId;
            const [me, users] = await Promise.all([
                requesterId ? User.findById(requesterId).select("blockedUsers").lean() : Promise.resolve(null),
                User.find({ _id: { $in: uniqueIds }, isDeleted: { $ne: true } })
                    .select("_id e2eePublicKey e2eeKeyVersion e2eeKeyFingerprint blockedUsers")
                    .lean(),
            ]);
            const myBlockedSet = new Set((me?.blockedUsers || []).map((id: any) => id.toString()));

            const keyMap: Record<string, { publicKey: string; keyVersion: number; fingerprint: string }> = {};
            for (const u of users) {
                const uid = u._id.toString();
                if (requesterId && uid !== String(requesterId)) {
                    const blockedMe = ((u as any).blockedUsers || []).some((id: any) => id.toString() === String(requesterId));
                    if (myBlockedSet.has(uid) || blockedMe) continue;
                }
                keyMap[uid] = {
                    publicKey: u.e2eePublicKey || "",
                    keyVersion: u.e2eeKeyVersion || 1,
                    fingerprint: u.e2eeKeyFingerprint || "",
                };
            }

            socket.emit("e2ee:getKeys", { success: true, data: keyMap });
        } catch (error) {
            console.log("e2ee:getKeys error:", error);
            socket.emit("e2ee:getKeys", { success: false, msg: "Failed to fetch keys" });
        }
    });

    socket.on("e2ee:setConversationKeys", async (data: {
        conversationId: string;
        encryptedKeys: Array<{
            userId: string;
            encryptedKey: string;
            nonce: string;
            senderPublicKey: string;
            keyVersion?: number;
        }>;
        keyVersion?: number;
    }) => {
        try {
            const userId = socket.data.userId;
            if (!userId || !data?.conversationId || !isValidObjectId(data.conversationId)) {
                socket.emit("e2ee:setConversationKeys", { success: false, msg: "Invalid conversation ID" });
                return;
            }
            if (!Array.isArray(data.encryptedKeys) || data.encryptedKeys.length === 0) {
                socket.emit("e2ee:setConversationKeys", { success: false, msg: "encryptedKeys required" });
                return;
            }

            const conversation = await Conversation.findById(data.conversationId)
                .select("participants encryptedKeys e2eeKeyVersion");
            if (!conversation) {
                socket.emit("e2ee:setConversationKeys", { success: false, msg: "Conversation not found" });
                return;
            }

            const participantSet = new Set(conversation.participants.map((p: any) => p.toString()));
            if (!participantSet.has(userId.toString())) {
                socket.emit("e2ee:setConversationKeys", { success: false, msg: "Not a member" });
                return;
            }

            const currentConvVersion = conversation.e2eeKeyVersion || 1;
            const maxAllowedVersion = currentConvVersion + 1;
            const requestedVersion = typeof data.keyVersion === "number" && Number.isFinite(data.keyVersion) && data.keyVersion >= 1
                ? Math.min(Math.floor(data.keyVersion), maxAllowedVersion)
                : currentConvVersion;

            const sanitized = data.encryptedKeys
                .filter((e) =>
                    e &&
                    isValidObjectId(String(e.userId)) &&
                    participantSet.has(String(e.userId)) &&
                    isValidMinBase64Length(e.encryptedKey, 48, 256) &&
                    isValidBase64Key(e.nonce, 24) &&
                    isValidBase64Key(e.senderPublicKey, 32)
                )
                .map((e) => {
                    const rawVer = typeof e.keyVersion === "number" && Number.isFinite(e.keyVersion) && e.keyVersion >= 1
                        ? Math.floor(e.keyVersion)
                        : requestedVersion;
                    return {
                        userId: e.userId as any,
                        encryptedKey: String(e.encryptedKey).trim(),
                        nonce: String(e.nonce).trim(),
                        senderPublicKey: e.senderPublicKey.trim(),
                        keyVersion: Math.min(rawVer, maxAllowedVersion),
                    };
                });

            if (sanitized.length === 0) {
                socket.emit("e2ee:setConversationKeys", { success: false, msg: "No valid key entries" });
                return;
            }

            const existingMap = new Map<string, any>();
            for (const existing of (conversation.encryptedKeys || [])) {
                existingMap.set(existing.userId.toString(), existing);
            }
            for (const entry of sanitized) {
                const uidStr = entry.userId.toString();
                const existing = existingMap.get(uidStr);
                if (!existing || entry.keyVersion > (existing.keyVersion ?? 1)) {
                    existingMap.set(uidStr, entry);
                }
            }

            const nextVersion = Math.max(currentConvVersion, requestedVersion);
            const mergedKeys = Array.from(existingMap.values());
            const updatedConv = await Conversation.findOneAndUpdate(
                { _id: data.conversationId, participants: userId },
                {
                    $set: {
                        isEncrypted: true,
                        e2eeKeyVersion: nextVersion,
                        encryptedKeys: mergedKeys,
                    },
                },
                { new: true }
            ).select("e2eeKeyVersion encryptedKeys");

            const finalVersion = updatedConv?.e2eeKeyVersion || nextVersion;
            const finalKeys = updatedConv?.encryptedKeys || mergedKeys;

            io.to(data.conversationId).emit("e2ee:conversationKeysUpdated", {
                success: true,
                data: {
                    conversationId: data.conversationId,
                    e2eeKeyVersion: finalVersion,
                    encryptedKeys: finalKeys,
                },
            });
            socket.emit("e2ee:setConversationKeys", { success: true, conversationId: data.conversationId });
        } catch (error) {
            console.log("e2ee:setConversationKeys error:", error);
            socket.emit("e2ee:setConversationKeys", { success: false, msg: "Failed to save conversation keys" });
        }
    });

    socket.on("e2ee:requestConversationKey", async (data: { conversationId: string }) => {
        try {
            const userId = socket.data.userId;
            if (!userId || !data?.conversationId || !isValidObjectId(data.conversationId)) return;
            assertRateLimit(`e2ee_req:${userId}`, 15, 60_000);

            const conversation = await Conversation.findOne({
                _id: data.conversationId,
                participants: userId,
            }).select("_id type participants").lean();
            if (!conversation) return;
            if (await filterBlockedDirect(conversation, userId)) return;

            const user = await User.findById(userId).select("e2eePublicKey e2eeKeyVersion").lean();
            if (!user?.e2eePublicKey) return;

            socket.to(data.conversationId).emit("e2ee:conversationKeyRequested", {
                conversationId: data.conversationId,
                requesterId: userId,
                requesterPublicKey: user.e2eePublicKey,
                keyVersion: user.e2eeKeyVersion || 1,
            });
        } catch (error) {
            console.log("e2ee:requestConversationKey error:", error);
        }
    });
}
