/**
 * frontend/utils/storageMetrics.ts
 *
 * Computes real AsyncStorage, Sticker Pack, Draft/Outbox, and Cached Media metrics
 * for StorageManagerScreen and tracks real session/persisted network byte counters.
 * Never reads or deletes SecureStore items (JWTs, PINs, or E2EE private/session keys).
 */

import AsyncStorage from "@react-native-async-storage/async-storage";
import { Image } from "expo-image";
import { estimateStickerStorageBytes } from "./stickerStorage";
import { clearMemoryChatCache } from "./chatCache";

const NETWORK_USAGE_KEY = "@bydrop_network_usage_v1";
let networkUsageQueue: Promise<unknown> = Promise.resolve();

export interface NetworkUsageStats {
    messagesSent: number;
    messagesReceived: number;
    messageBytes: number;
    mediaBytes: number;
    callBytes: number;
    lastResetAt: number;
}

export const DEFAULT_NETWORK_USAGE: NetworkUsageStats = {
    messagesSent: 0,
    messagesReceived: 0,
    messageBytes: 0,
    mediaBytes: 0,
    callBytes: 0,
    lastResetAt: Date.now(),
};

export interface RealStorageBreakdown {
    photosBytes: number;
    audioBytes: number;
    docsBytes: number;
    cacheBytes: number;
    totalBytes: number;
    localKeysCount: number;
    clearableKeysCount: number;
    stickerCountBytes: number;
}

function utf8ByteLength(str: string | null | undefined): number {
    if (!str) return 0;
    try {
        if (typeof TextEncoder !== "undefined") {
            return new TextEncoder().encode(str).length;
        }
    } catch {}
    return str.length * 2;
}

export function formatBytesCompact(bytes: number): string {
    if (!Number.isFinite(bytes) || bytes <= 0) return "0 KB";
    if (bytes < 1024) return `${Math.round(bytes)} B`;
    const kb = bytes / 1024;
    if (kb < 1024) return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB`;
    const mb = kb / 1024;
    return `${mb.toFixed(mb >= 100 ? 0 : 2)} MB`;
}

export function bytesToMbNumber(bytes: number): number {
    if (!Number.isFinite(bytes) || bytes <= 0) return 0;
    return bytes / (1024 * 1024);
}

/**
 * Classifies and sums real bytes across local AsyncStorage keys & Sticker packs.
 * SecureStore entries (JWT, PINs, E2EE keys) live outside AsyncStorage and are never touched.
 */
export async function computeRealStorageBreakdown(): Promise<RealStorageBreakdown> {
    let photosBytes = 0;
    let audioBytes = 0;
    let docsBytes = 0;
    let cacheBytes = 0;
    let clearableKeysCount = 0;

    const stickerCountBytes = await estimateStickerStorageBytes().catch(() => 0);
    photosBytes += stickerCountBytes;

    try {
        const allKeys = await AsyncStorage.getAllKeys();
        const appKeys = allKeys.filter((k) => k.startsWith("@bydrop_") || k.startsWith("bydrop_"));
        const entries = appKeys.length > 0 ? await AsyncStorage.multiGet(appKeys) : [];

        for (const [k, v] of entries) {
            const valBytes = utf8ByteLength(v);
            if (!v || k === "@bydrop_sticker_packs_v1") {
                // Sticker pack size already accounted for via estimateStickerStorageBytes
                continue;
            }

            if (k.startsWith("@bydrop_cache_msgs_")) {
                clearableKeysCount++;
                // Inspect cached message JSON to separate voice / media metadata from cache envelope
                try {
                    const parsed = JSON.parse(v);
                    if (Array.isArray(parsed)) {
                        let accounted = 0;
                        for (const msg of parsed) {
                            const msgSize = utf8ByteLength(JSON.stringify(msg));
                            if (msg?.type === "voice" || msg?.voiceUrl) {
                                audioBytes += msgSize;
                            } else if (
                                msg?.type === "image" ||
                                msg?.type === "video" ||
                                msg?.type === "gif" ||
                                msg?.attachement
                            ) {
                                photosBytes += msgSize;
                            } else if (msg?.type === "file") {
                                docsBytes += msgSize;
                            } else {
                                cacheBytes += msgSize;
                            }
                            accounted += msgSize;
                        }
                        if (valBytes > accounted) {
                            cacheBytes += valBytes - accounted;
                        }
                        continue;
                    }
                } catch {}
                cacheBytes += valBytes;
            } else if (
                k.startsWith("@bydrop_cache_") ||
                k === "@bydrop_silent_msg_ids_v1" ||
                k === NETWORK_USAGE_KEY
            ) {
                clearableKeysCount++;
                cacheBytes += valBytes;
            } else if (
                k.startsWith("@bydrop_draft_") ||
                k.startsWith("@bydrop_outbox_") ||
                k.startsWith("@bydrop_scheduled_") ||
                k.startsWith("@bydrop_scratchpad_") ||
                k.startsWith("@bydrop_contact_notes_") ||
                k.startsWith("@bydrop_checklist_state_")
            ) {
                docsBytes += valBytes;
            } else if (k.includes("voice") || k.includes("audio")) {
                audioBytes += valBytes;
            } else {
                docsBytes += valBytes;
            }
        }

        const totalBytes = photosBytes + audioBytes + docsBytes + cacheBytes;
        return {
            photosBytes,
            audioBytes,
            docsBytes,
            cacheBytes,
            totalBytes,
            localKeysCount: appKeys.length,
            clearableKeysCount,
            stickerCountBytes,
        };
    } catch {
        const totalBytes = photosBytes;
        return {
            photosBytes,
            audioBytes: 0,
            docsBytes: 0,
            cacheBytes: 0,
            totalBytes,
            localKeysCount: 0,
            clearableKeysCount: 0,
            stickerCountBytes,
        };
    }
}

/**
 * Clears ONLY temporary caches (image disk/memory caches + @bydrop_cache_* + transient IDs).
 * Never removes drafts, outbox, stickers, broadcast lists, preferences, or SecureStore secrets.
 */
export async function clearRealAppCache(): Promise<{ freedBytes: number }> {
    const before = await computeRealStorageBreakdown();
    try {
        const allKeys = await AsyncStorage.getAllKeys();
        const cacheKeys = allKeys.filter(
            (k) =>
                k.startsWith("@bydrop_cache_") ||
                k === "@bydrop_silent_msg_ids_v1" ||
                k === NETWORK_USAGE_KEY
        );
        clearMemoryChatCache();
        await Promise.all([
            Image.clearDiskCache?.().catch(() => false),
            Image.clearMemoryCache?.().catch(() => false),
            cacheKeys.length > 0 ? AsyncStorage.multiRemove(cacheKeys).catch(() => {}) : Promise.resolve(),
        ]);
    } catch {}
    const after = await computeRealStorageBreakdown();
    const freedBytes = Math.max(0, before.totalBytes - after.totalBytes);
    return { freedBytes };
}

export async function getNetworkUsageStats(): Promise<NetworkUsageStats> {
    try {
        const raw = await AsyncStorage.getItem(NETWORK_USAGE_KEY);
        if (!raw) return { ...DEFAULT_NETWORK_USAGE };
        const parsed = JSON.parse(raw);
        return {
            messagesSent: Number(parsed?.messagesSent) || 0,
            messagesReceived: Number(parsed?.messagesReceived) || 0,
            messageBytes: Number(parsed?.messageBytes) || 0,
            mediaBytes: Number(parsed?.mediaBytes) || 0,
            callBytes: Number(parsed?.callBytes) || 0,
            lastResetAt: Number(parsed?.lastResetAt) || Date.now(),
        };
    } catch {
        return { ...DEFAULT_NETWORK_USAGE };
    }
}

export async function recordNetworkUsage(delta: {
    messagesSent?: number;
    messagesReceived?: number;
    messageBytes?: number;
    mediaBytes?: number;
    callBytes?: number;
}): Promise<void> {
    return new Promise((resolve) => {
        networkUsageQueue = networkUsageQueue.then(async () => {
            try {
                const cur = await getNetworkUsageStats();
                const next: NetworkUsageStats = {
                    messagesSent: cur.messagesSent + Math.max(0, delta.messagesSent || 0),
                    messagesReceived: cur.messagesReceived + Math.max(0, delta.messagesReceived || 0),
                    messageBytes: cur.messageBytes + Math.max(0, delta.messageBytes || 0),
                    mediaBytes: cur.mediaBytes + Math.max(0, delta.mediaBytes || 0),
                    callBytes: cur.callBytes + Math.max(0, delta.callBytes || 0),
                    lastResetAt: cur.lastResetAt,
                };
                await AsyncStorage.setItem(NETWORK_USAGE_KEY, JSON.stringify(next));
            } catch {} finally {
                resolve();
            }
        });
    });
}

export async function resetNetworkUsageStats(): Promise<NetworkUsageStats> {
    const clean: NetworkUsageStats = {
        messagesSent: 0,
        messagesReceived: 0,
        messageBytes: 0,
        mediaBytes: 0,
        callBytes: 0,
        lastResetAt: Date.now(),
    };
    try {
        await AsyncStorage.setItem(NETWORK_USAGE_KEY, JSON.stringify(clean));
    } catch {}
    return clean;
}
