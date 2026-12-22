import { MessageType } from "../types";

export function inferMessageType(data: {
    type?: string;
    voiceUrl?: string;
    attachement?: string;
    attachmentMeta?: {
        url?: string;
        mimeType?: string;
        resourceType?: string;
    };
    location?: { latitude?: number };
    systemEvent?: { kind?: string };
    callMeta?: { callId?: string };
}): MessageType {
    if (data.type) return data.type as MessageType;
    if (data.systemEvent?.kind) return "system";
    if (data.callMeta?.callId) return "call";
    if (data.voiceUrl) return "voice";
    if (data.location?.latitude != null) return "location";
    const mime = data.attachmentMeta?.mimeType || "";
    const resource = data.attachmentMeta?.resourceType || "";
    // Strip query/hash so GIPHY-style URLs (giphy.gif?cid=...) classify correctly
    const rawCandidate = typeof data.attachement === "string" && data.attachement
        ? data.attachement
        : (typeof data.attachmentMeta?.url === "string" ? data.attachmentMeta.url : "");
    const urlPath = rawCandidate ? rawCandidate.split(/[?#]/)[0].toLowerCase() : "";
    // Check for GIF: mimeType is image/gif or URL path ends with .gif
    if (mime === "image/gif" || urlPath.endsWith(".gif")) {
        return "gif";
    }
    if (resource === "video" || mime.startsWith("video/")) return "video";
    if (resource === "image" || mime.startsWith("image/") || /\.(png|jpe?g|webp|heic)$/.test(urlPath)) {
        return "image";
    }
    if (data.attachmentMeta?.url || data.attachement) return "file";
    return "text";
}

function mapToPlainObject(val: any): Record<string, any> | undefined {
    if (!val) return undefined;
    if (val instanceof Map) {
        return Object.fromEntries(val.entries());
    }
    if (typeof val === "object" && !Array.isArray(val)) {
        return { ...val };
    }
    return undefined;
}

export function formatMessagePayload(message: any, extras?: {
    sender?: { id: string; name: string; avatar?: string | null };
    replyTo?: any;
}) {
    const sender = extras?.sender || (message.senderId?._id ? {
        id: message.senderId._id,
        name: message.senderId.name,
        avatar: message.senderId.avatar,
    } : undefined);

    const isDeleted = Boolean(message.isDeleted);

    return {
        id: message._id || message.id,
        content: isDeleted ? "" : (message.content || ""),
        sender,
        attachement: isDeleted
            ? null
            : ((message.type === "image" || message.type === "video" || message.type === "file" || message.type === "gif")
                ? (message.attachement || message.attachmentMeta?.url || null)
                : null),
        createdAt: message.createdAt instanceof Date
            ? message.createdAt.toISOString()
            : message.createdAt,
        conversationId: message.conversationId,
        replyTo: extras?.replyTo ?? message.replyTo ?? null,
        reactions: isDeleted
            ? []
            : (message.reactions || []).map((r: any) => ({
                emoji: r.emoji,
                userId: r.userId?.toString?.() || r.userId,
                userName: r.userName,
            })),
        voiceUrl: isDeleted ? null : (message.voiceUrl || null),
        voiceDuration: isDeleted ? 0 : (message.voiceDuration || 0),
        transcript: isDeleted ? "" : (message.transcript || ""),
        isDeleted,
        isEdited: message.isEdited || false,
        type: message.type || "text",

        // ✅ REQUIRED FOR POLLS
        poll: !isDeleted && message.type === "poll" ? message.poll || null : null,
        checklist: !isDeleted && message.type === "checklist" ? message.checklist || null : null,
        cardState: !isDeleted && message.cardState ? {
            checklistCompleted: mapToPlainObject(message.cardState.checklistCompleted) || {},
            splitPaid: mapToPlainObject(message.cardState.splitPaid) || {},
            eventRsvp: mapToPlainObject(message.cardState.eventRsvp) || {},
            wyrVotes: mapToPlainObject(message.cardState.wyrVotes) || {},
        } : null,

        attachmentMeta: isDeleted ? null : (message.attachmentMeta || null),
        location: isDeleted ? null : (message.location || null),
        systemEvent: message.systemEvent || null,
        callMeta: isDeleted ? null : (message.callMeta || null),
        expiresAt: message.expiresAt || null,
        storyId: message.storyId || null,
        isPinned: isDeleted ? false : (message.isPinned || false),
        isForwarded: message.isForwarded || false,
        isSilent: message.isSilent || false,
        isViewOnce: isDeleted ? false : (message.isViewOnce || false),
        isEncrypted: Boolean(message.isEncrypted),
        e2ee: isDeleted ? null : (message.e2ee || null),
        viewOnceOpenedBy: isDeleted ? [] : (message.viewOnceOpenedBy || []).map((u: any) => u.toString?.() || u),
    };
}

/** Mask voter identities for anonymous polls according to the viewing user. */
export function maskAnonymousPoll(poll: any, viewerId?: string | null) {
    if (!poll || !poll.isAnonymous) return poll;
    const rawPoll = typeof poll.toObject === "function" ? poll.toObject() : poll;
    const safeViewerId = viewerId ? String(viewerId) : "";
    return {
        ...rawPoll,
        options: (rawPoll.options || []).map((opt: any) => ({
            id: opt.id,
            text: opt.text,
            votes: (opt.votes || []).map((v: any) => {
                const isViewer = Boolean(safeViewerId && v.userId?.toString?.() === safeViewerId);
                return {
                    userId: isViewer ? v.userId : "anon",
                    userName: isViewer ? v.userName : "Anonymous",
                };
            }),
        })),
    };
}

// SVG is intentionally excluded: it can contain executable scripts and must never be stored/served.
const ALLOWED_MIME = new Set([
    "image/jpeg", "image/png", "image/gif", "image/webp", "image/heic",
    "video/mp4", "video/quicktime", "video/webm",
    "audio/m4a", "audio/mp4", "audio/mpeg", "audio/aac", "audio/wav", "audio/webm", "audio/x-m4a",
    "application/pdf",
    "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.ms-excel",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "application/vnd.ms-powerpoint",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    "text/plain",
    "application/zip",
    "application/octet-stream",
]);

const BLOCKED_EXTENSIONS = new Set([
    "exe", "bat", "cmd", "sh", "ps1", "msi", "apk", "ipa", "jar", "scr", "com", "pif", "reg", "lnk", "hta", "xml", "xsl",
    "js", "mjs", "cjs", "ts", "jsx", "tsx",
    "html", "htm", "xhtml", "svg", "php", "py", "rb", "pl", "cgi", "vbs", "dll", "so",
]);

export const MAX_FILE_BYTES = 25 * 1024 * 1024;

function extractExtension(nameOrUrl: string): string {
    const clean = nameOrUrl.split(/[?#]/)[0].trim().toLowerCase();
    const lastDot = clean.lastIndexOf(".");
    if (lastDot < 0) return "";
    return clean.slice(lastDot + 1);
}

export function validateAttachment(meta?: {
    url?: string;
    mimeType?: string;
    size?: number;
    name?: string;
}) {
    if (!meta) return;
    if (meta.url !== undefined) {
        if (typeof meta.url !== "string" || !/^https:\/\//i.test(meta.url.trim())) {
            throw new Error("Invalid attachment URL (HTTPS required)");
        }
        const urlExt = extractExtension(meta.url);
        if (urlExt && BLOCKED_EXTENSIONS.has(urlExt)) {
            throw new Error("Executable or script file types are not allowed");
        }
    }
    if (meta.size !== undefined && (typeof meta.size !== "number" || !Number.isFinite(meta.size) || meta.size < 0 || meta.size > MAX_FILE_BYTES)) {
        throw new Error("File is too large (max 25MB)");
    }
    if (meta.mimeType !== undefined) {
        if (typeof meta.mimeType !== "string") {
            throw new Error("This file type is not allowed");
        }
        const lowerMime = meta.mimeType.trim().toLowerCase();
        // Block SVG, HTML, and script MIME types even under image/* or text/*
        if (
            lowerMime.includes("svg") ||
            lowerMime.includes("html") ||
            lowerMime.includes("javascript") ||
            lowerMime.includes("ecmascript")
        ) {
            throw new Error("Executable or script file types are not allowed");
        }
        if (!ALLOWED_MIME.has(lowerMime) && !lowerMime.startsWith("image/") && !lowerMime.startsWith("audio/")) {
            throw new Error("This file type is not allowed");
        }
    }
    if (meta.name !== undefined) {
        if (typeof meta.name !== "string" || /[<>:"/\\|?*\x00-\x1F]/.test(meta.name)) {
            throw new Error("Invalid file name");
        }
        const nameExt = extractExtension(meta.name);
        if (nameExt && BLOCKED_EXTENSIONS.has(nameExt)) {
            throw new Error("Executable or script file types are not allowed");
        }
    }
}
