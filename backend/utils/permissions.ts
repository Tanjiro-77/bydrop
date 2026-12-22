import Conversation from "../modals/Conversation";
import User from "../modals/User";
import { isValidObjectId, Types } from "mongoose";

export async function getMembership(conversationId: string, userId: string) {
    if (!conversationId || !isValidObjectId(conversationId) || !userId || !isValidObjectId(userId)) {
        return { conversation: null, isMember: false, isAdmin: false };
    }
    const conversation = await Conversation.findById(conversationId);
    if (!conversation) return { conversation: null, isMember: false, isAdmin: false };
    const isMember = conversation.participants.some((p) => p.toString() === userId.toString());
    const isAdmin = isMember && (
        conversation.admins?.some((p) => p.toString() === userId.toString())
        || conversation.createdBy?.toString() === userId.toString()
    );
    return { conversation, isMember, isAdmin };
}

export function isGroupAdmin(conversation: any, userId: string) {
    if (!Array.isArray(conversation.participants) || !conversation.participants.some((p: Types.ObjectId) => p.toString() === userId.toString())) {
        return false;
    }
    return conversation.admins?.some((p: Types.ObjectId) => p.toString() === userId.toString())
        || conversation.createdBy?.toString() === userId.toString();
}

export async function areBlocked(userA: string, userB: string): Promise<boolean> {
    const idA = userA?.toString();
    const idB = userB?.toString();
    if (!idA || !idB || idA === idB) return false;
    const users = await User.find({ _id: { $in: [idA, idB] } })
        .select("_id blockedUsers")
        .lean();
    if (users.length < 2) return false;
    const a = users.find((u) => u._id.toString() === idA);
    const b = users.find((u) => u._id.toString() === idB);
    if (!a || !b) return false;
    const aBlocked = (a.blockedUsers || []).some((id: Types.ObjectId) => id.toString() === idB);
    const bBlocked = (b.blockedUsers || []).some((id: Types.ObjectId) => id.toString() === idA);
    return aBlocked || bBlocked;
}

export async function filterBlockedDirect(conversation: any, senderId: string): Promise<boolean> {
    if (conversation.type !== "direct") return false;
    const other = conversation.participants.find((p: Types.ObjectId) => p.toString() !== senderId.toString());
    if (!other) return false;
    return areBlocked(senderId, other.toString());
}

export function canSendInGroup(conversation: any, userId: string) {
    if (conversation.type !== "group") return true;
    if (conversation.permissions?.sendMessages === "admins") {
        return isGroupAdmin(conversation, userId);
    }
    return true;
}

export function sanitizeLastSeen(viewerId: string, target: any, isContact: boolean) {
    const visibility = target.privacy?.lastSeen || "everyone";
    if (visibility === "nobody" && viewerId !== target._id.toString()) {
        return { isOnline: false, lastSeen: null, hidden: true };
    }
    if (visibility === "contacts" && !isContact && viewerId !== target._id.toString()) {
        return { isOnline: false, lastSeen: null, hidden: true };
    }
    const lastSeenDate = target.lastSeen instanceof Date
        ? target.lastSeen
        : target.lastSeen
        ? new Date(target.lastSeen)
        : null;
    const lastSeenIso = lastSeenDate && !Number.isNaN(lastSeenDate.getTime())
        ? lastSeenDate.toISOString()
        : null;
    return {
        isOnline: target.isOnline || false,
        lastSeen: lastSeenIso,
        hidden: false,
    };
}
