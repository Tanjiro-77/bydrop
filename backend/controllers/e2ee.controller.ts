import { Request, Response } from "express";
import { isValidObjectId } from "mongoose";
import User from "../modals/User";
import Conversation from "../modals/Conversation";
import { getIO } from "../socket/io";
import { areBlocked } from "../utils/permissions";

const STRICT_BASE64_RE = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
const MAX_BACKUP_FIELD_CHARS = 4096;

function isValidBase64Key(val: unknown, expectedByteLength = 32): boolean {
    if (typeof val !== "string") return false;
    const trimmed = val.trim();
    if (!trimmed || !STRICT_BASE64_RE.test(trimmed)) return false;
    try {
        const buf = Buffer.from(trimmed, "base64");
        return buf.length === expectedByteLength;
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

export async function publishE2EEKey(req: Request, res: Response) {
    try {
        const userId = (req as any).user?.id;
        if (!userId) return res.status(401).json({ success: false, msg: "Unauthorized" });

        const { publicKey, keyVersion, fingerprint: rawFingerprint, keyBackup } = req.body || {};
        if (!isValidBase64Key(publicKey, 32)) {
            return res.status(400).json({ success: false, msg: "Invalid E2EE public key (expected 32-byte base64)" });
        }

        const newKeyVersion = typeof keyVersion === "number" && keyVersion >= 1 ? Math.floor(keyVersion) : 1;
        const fingerprint = typeof rawFingerprint === "string" ? rawFingerprint.trim().slice(0, 128) : "";

        // Prevent accidental overwrites: only update if keyVersion is higher than existing,
        // or if no existing key exists (first-time setup)
        const existingUser = await User.findById(userId).select("e2eePublicKey e2eeKeyVersion e2eeKeyFingerprint e2eeKeyBackup").lean();
        if (existingUser?.e2eePublicKey && (existingUser.e2eeKeyVersion ?? 1) >= newKeyVersion) {
            // Key already exists with same or higher version - reject to prevent accidental overwrites
            return res.status(409).json({
                success: false,
                msg: "E2EE key already exists with equal or higher version. Use key rotation for updates.",
                data: {
                    userId,
                    publicKey: existingUser.e2eePublicKey,
                    keyVersion: existingUser.e2eeKeyVersion,
                    fingerprint: existingUser.e2eeKeyFingerprint || "",
                },
            });
        }

        const update: Record<string, any> = {
            e2eePublicKey: publicKey.trim(),
            e2eeKeyVersion: newKeyVersion,
            e2eeKeyFingerprint: fingerprint,
        };

        if (keyBackup && typeof keyBackup === "object") {
            const { ciphertext, nonce, salt, kdfVersion } = keyBackup;
            if (
                typeof ciphertext === "string" &&
                typeof nonce === "string" &&
                typeof salt === "string" &&
                ciphertext.length <= MAX_BACKUP_FIELD_CHARS &&
                nonce.length <= 256 &&
                salt.length <= 256 &&
                STRICT_BASE64_RE.test(ciphertext.trim()) &&
                STRICT_BASE64_RE.test(nonce.trim()) &&
                STRICT_BASE64_RE.test(salt.trim())
            ) {
                update.e2eeKeyBackup = {
                    ciphertext: ciphertext.trim(),
                    nonce: nonce.trim(),
                    salt: salt.trim(),
                    kdfVersion: typeof kdfVersion === "number" && Number.isFinite(kdfVersion) ? Math.floor(kdfVersion) : 1,
                };
            }
        }

        const updated = await User.findOneAndUpdate(
            {
                _id: userId,
                $or: [
                    { e2eePublicKey: { $in: ["", null] } },
                    { e2eePublicKey: { $exists: false } },
                    { e2eeKeyVersion: { $lt: newKeyVersion } },
                ],
            },
            { $set: update },
            { new: true }
        )
            .select("_id e2eePublicKey e2eeKeyVersion e2eeKeyFingerprint")
            .lean();

        if (!updated) {
            const latest = await User.findById(userId)
                .select("e2eePublicKey e2eeKeyVersion e2eeKeyFingerprint")
                .lean();
            if (!latest) return res.status(404).json({ success: false, msg: "User not found" });
            return res.status(409).json({
                success: false,
                msg: "E2EE key already exists with equal or higher version. Use key rotation for updates.",
                data: {
                    userId,
                    publicKey: latest.e2eePublicKey,
                    keyVersion: latest.e2eeKeyVersion,
                    fingerprint: latest.e2eeKeyFingerprint || "",
                },
            });
        }

        return res.json({
            success: true,
            data: {
                userId: updated._id.toString(),
                publicKey: updated.e2eePublicKey,
                keyVersion: updated.e2eeKeyVersion || 1,
                fingerprint: updated.e2eeKeyFingerprint || "",
            },
        });
    } catch (error: any) {
        console.error("publishE2EEKey error:", error);
        return res.status(500).json({ success: false, msg: "Failed to publish E2EE key" });
    }
}

export async function getUserPublicKey(req: Request, res: Response) {
    try {
        const requesterId = (req as any).userId || (req as any).user?.id;
        const targetId = String(req.params.userId || "");
        if (!isValidObjectId(targetId)) {
            return res.status(400).json({ success: false, msg: "Invalid user ID" });
        }
        if (requesterId && (await areBlocked(requesterId, targetId))) {
            return res.status(403).json({ success: false, msg: "Forbidden" });
        }

        const user = await User.findOne({ _id: targetId, isDeleted: { $ne: true } })
            .select("_id e2eePublicKey e2eeKeyVersion e2eeKeyFingerprint")
            .lean();

        if (!user) return res.status(404).json({ success: false, msg: "User not found" });

        return res.json({
            success: true,
            data: {
                userId: user._id.toString(),
                publicKey: user.e2eePublicKey || "",
                keyVersion: user.e2eeKeyVersion || 1,
                fingerprint: user.e2eeKeyFingerprint || "",
            },
        });
    } catch (error: any) {
        console.error("getUserPublicKey error:", error);
        return res.status(500).json({ success: false, msg: "Failed to fetch E2EE public key" });
    }
}

export async function getBatchPublicKeys(req: Request, res: Response) {
    try {
        const rawIds = req.body?.userIds;
        if (!Array.isArray(rawIds)) {
            return res.status(400).json({ success: false, msg: "userIds array is required" });
        }

        const uniqueIds = Array.from(new Set(rawIds.map((id) => String(id))))
            .filter((id) => isValidObjectId(id))
            .slice(0, 100);

        if (uniqueIds.length === 0) {
            return res.json({ success: true, data: {} });
        }

        const requesterId = (req as any).userId || (req as any).user?.id;
        const users = await User.find({ _id: { $in: uniqueIds }, isDeleted: { $ne: true } })
            .select("_id e2eePublicKey e2eeKeyVersion e2eeKeyFingerprint blockedUsers")
            .lean();

        const me = requesterId
            ? await User.findById(requesterId).select("blockedUsers").lean()
            : null;
        const myBlockedSet = new Set((me?.blockedUsers || []).map((id: any) => id.toString()));

        const keyMap: Record<string, { publicKey: string; keyVersion: number; fingerprint: string }> = {};
        for (const u of users) {
            const uid = u._id.toString();
            if (requesterId && uid !== String(requesterId)) {
                const blockedRequester = ((u as any).blockedUsers || []).some((id: any) => id.toString() === String(requesterId));
                if (myBlockedSet.has(uid) || blockedRequester) continue;
            }
            keyMap[uid] = {
                publicKey: u.e2eePublicKey || "",
                keyVersion: u.e2eeKeyVersion || 1,
                fingerprint: u.e2eeKeyFingerprint || "",
            };
        }

        return res.json({ success: true, data: keyMap });
    } catch (error: any) {
        console.error("getBatchPublicKeys error:", error);
        return res.status(500).json({ success: false, msg: "Failed to fetch E2EE public keys" });
    }
}

export async function updateE2EEKeyBackup(req: Request, res: Response) {
    try {
        const userId = (req as any).user?.id;
        if (!userId) return res.status(401).json({ success: false, msg: "Unauthorized" });

        const { keyBackup } = req.body || {};
        if (!keyBackup || typeof keyBackup !== "object") {
            return res.status(400).json({ success: false, msg: "Valid keyBackup object is required" });
        }
        const { ciphertext, nonce, salt, kdfVersion } = keyBackup;
        if (
            !isValidMinBase64Length(ciphertext, 16, MAX_BACKUP_FIELD_CHARS) ||
            !isValidBase64Key(nonce, 24) ||
            !isValidMinBase64Length(salt, 8, 128)
        ) {
            return res.status(400).json({ success: false, msg: "Invalid keyBackup fields" });
        }

        const updated = await User.findByIdAndUpdate(
            userId,
            {
                $set: {
                    e2eeKeyBackup: {
                        ciphertext: String(ciphertext).trim(),
                        nonce: String(nonce).trim(),
                        salt: String(salt).trim(),
                        kdfVersion: typeof kdfVersion === "number" && Number.isFinite(kdfVersion) ? Math.floor(kdfVersion) : 3,
                    },
                },
            },
            { new: true }
        )
            .select("_id e2eeKeyVersion e2eeKeyFingerprint")
            .lean();

        if (!updated) return res.status(404).json({ success: false, msg: "User not found" });

        return res.json({
            success: true,
            msg: "E2EE key backup updated",
            data: {
                keyVersion: updated.e2eeKeyVersion || 1,
                fingerprint: updated.e2eeKeyFingerprint || "",
            },
        });
    } catch (error: any) {
        console.error("updateE2EEKeyBackup error:", error);
        return res.status(500).json({ success: false, msg: "Failed to save E2EE key backup" });
    }
}

export async function getE2EEKeyBackup(req: Request, res: Response) {
    try {
        const userId = (req as any).user?.id;
        if (!userId) return res.status(401).json({ success: false, msg: "Unauthorized" });

        const user = await User.findById(userId)
            .select("e2eePublicKey e2eeKeyVersion e2eeKeyFingerprint e2eeKeyBackup")
            .lean();

        if (!user) return res.status(404).json({ success: false, msg: "User not found" });

        return res.json({
            success: true,
            data: {
                publicKey: user.e2eePublicKey || "",
                keyVersion: user.e2eeKeyVersion || 1,
                fingerprint: user.e2eeKeyFingerprint || "",
                keyBackup: user.e2eeKeyBackup?.ciphertext ? user.e2eeKeyBackup : null,
            },
        });
    } catch (error: any) {
        console.error("getE2EEKeyBackup error:", error);
        return res.status(500).json({ success: false, msg: "Failed to fetch E2EE key backup" });
    }
}

export async function getConversationKeys(req: Request, res: Response) {
    try {
        const userId = (req as any).user?.id;
        const conversationId = String(req.params.conversationId || "");
        if (!userId) return res.status(401).json({ success: false, msg: "Unauthorized" });
        if (!isValidObjectId(conversationId)) {
            return res.status(400).json({ success: false, msg: "Invalid conversation ID" });
        }

        const conversation = await Conversation.findById(conversationId)
            .select("participants encryptedKeys e2eeKeyVersion")
            .lean();
        if (!conversation) return res.status(404).json({ success: false, msg: "Conversation not found" });

        const isMember = (conversation.participants || []).some((p: any) => p.toString() === userId.toString());
        if (!isMember) {
            return res.status(403).json({ success: false, msg: "Not a member of this conversation" });
        }

        return res.json({
            success: true,
            data: {
                conversationId,
                e2eeKeyVersion: conversation.e2eeKeyVersion || 1,
                encryptedKeys: conversation.encryptedKeys || [],
            },
        });
    } catch (error: any) {
        console.error("getConversationKeys error:", error);
        return res.status(500).json({ success: false, msg: "Failed to fetch conversation keys" });
    }
}

export async function setConversationKeys(req: Request, res: Response) {
    try {
        const userId = (req as any).user?.id;
        const conversationId = String(req.params.conversationId || "");
        if (!userId) return res.status(401).json({ success: false, msg: "Unauthorized" });
        if (!isValidObjectId(conversationId)) {
            return res.status(400).json({ success: false, msg: "Invalid conversation ID" });
        }

        const { encryptedKeys, keyVersion } = req.body || {};
        if (!Array.isArray(encryptedKeys) || encryptedKeys.length === 0) {
            return res.status(400).json({ success: false, msg: "encryptedKeys array is required" });
        }

        const conversation = await Conversation.findById(conversationId).select("participants encryptedKeys e2eeKeyVersion");
        if (!conversation) return res.status(404).json({ success: false, msg: "Conversation not found" });

        const participantSet = new Set(conversation.participants.map((p: any) => p.toString()));
        if (!participantSet.has(userId.toString())) {
            return res.status(403).json({ success: false, msg: "Not a member of this conversation" });
        }

        const currentConvVersion = conversation.e2eeKeyVersion || 1;
        const maxAllowedVersion = currentConvVersion + 1;
        const requestedConvVersion = typeof keyVersion === "number" && Number.isFinite(keyVersion) && keyVersion >= 1
            ? Math.min(Math.floor(keyVersion), maxAllowedVersion)
            : currentConvVersion;

        const sanitizedEntries = encryptedKeys
            .filter((e: any) =>
                e &&
                isValidObjectId(String(e.userId)) &&
                participantSet.has(String(e.userId)) &&
                isValidMinBase64Length(e.encryptedKey, 48, 256) &&
                isValidBase64Key(e.nonce, 24) &&
                isValidBase64Key(e.senderPublicKey, 32)
            )
            .map((e: any) => {
                const rawVer = typeof e.keyVersion === "number" && Number.isFinite(e.keyVersion) && e.keyVersion >= 1
                    ? Math.floor(e.keyVersion)
                    : requestedConvVersion;
                return {
                    userId: e.userId,
                    encryptedKey: String(e.encryptedKey).trim(),
                    nonce: String(e.nonce).trim(),
                    senderPublicKey: e.senderPublicKey.trim(),
                    keyVersion: Math.min(rawVer, maxAllowedVersion),
                };
            });

        if (sanitizedEntries.length === 0) {
            return res.status(400).json({ success: false, msg: "No valid encryptedKeys entries" });
        }

        const existingMap = new Map<string, any>();
        for (const existing of (conversation.encryptedKeys || [])) {
            existingMap.set(existing.userId.toString(), existing);
        }
        for (const entry of sanitizedEntries) {
            const uidStr = entry.userId.toString();
            const existing = existingMap.get(uidStr);
            // Do not silently overwrite an existing wrapped key unless rotating to a strictly higher keyVersion
            if (!existing || entry.keyVersion > (existing.keyVersion ?? 1)) {
                existingMap.set(uidStr, entry);
            }
        }

        const nextConvVersion = Math.max(currentConvVersion, requestedConvVersion);
        const mergedKeys = Array.from(existingMap.values());
        const savedConv = await Conversation.findOneAndUpdate(
            { _id: conversationId, participants: userId },
            {
                $set: {
                    isEncrypted: true,
                    e2eeKeyVersion: nextConvVersion,
                    encryptedKeys: mergedKeys,
                },
            },
            { new: true }
        ).select("e2eeKeyVersion encryptedKeys");

        if (!savedConv) {
            return res.status(404).json({ success: false, msg: "Conversation not found" });
        }
        const finalVersion = savedConv.e2eeKeyVersion || nextConvVersion;
        const finalKeys = savedConv.encryptedKeys || mergedKeys;

        try {
            const io = getIO();
            io.to(conversationId).emit("e2ee:conversationKeysUpdated", {
                success: true,
                data: {
                    conversationId,
                    e2eeKeyVersion: finalVersion,
                    encryptedKeys: finalKeys,
                },
            });
        } catch {
            // Socket IO may not be initialized in unit tests
        }

        return res.json({
            success: true,
            data: {
                conversationId,
                e2eeKeyVersion: finalVersion,
                encryptedKeys: finalKeys,
            },
        });
    } catch (error: any) {
        console.error("setConversationKeys error:", error);
        return res.status(500).json({ success: false, msg: "Failed to save conversation keys" });
    }
}
