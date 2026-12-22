import nacl from "tweetnacl";
import * as Crypto from "expo-crypto";
import axios from "axios";
import { API_URL } from "../constants";
import { deleteSecureItem, getAuthToken, getSecureItem, setSecureItem } from "./secureStore";

// PBKDF2 iteration counts - OWASP recommended minimum is 600,000 for PBKDF2-SHA256
// We use 100,000 as a balance between security and performance on mobile devices
// This is stronger than the previous 4096 iterations of nacl.hash
export const KDF_ITERATIONS_V1 = 4096; // Legacy: nacl.hash-based (deprecated but supported for read)
export const KDF_ITERATIONS_V2 = 100000; // Legacy: PBKDF2-SHA256
export const KDF_ITERATIONS_V3 = 50000; // Fast synchronous salted SHA-512 stretching for mobile backup
import { getSocket } from "../socket/socket";

// Seed TweetNaCl PRNG with Expo's native CSPRNG (with WebCrypto fallback)
let prngInitialized = false;
function ensurePrng() {
    if (prngInitialized) return;
    nacl.setPRNG((x: Uint8Array, n: number) => {
        if (n <= 0) return;
        try {
            const random = Crypto.getRandomBytes(n);
            for (let i = 0; i < n; i++) {
                x[i] = random[i];
            }
            return;
        } catch {
            // Fallback to WebCrypto if available
            const webCrypto = (globalThis as any)?.crypto;
            if (webCrypto && typeof webCrypto.getRandomValues === "function") {
                webCrypto.getRandomValues(x.subarray(0, n));
                return;
            }
            throw new Error("No secure CSPRNG available on this device");
        }
    });
    prngInitialized = true;
}

const B64_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

export function bytesToBase64(bytes: Uint8Array): string {
    const chunks: string[] = [];
    const len = bytes.length;
    for (let i = 0; i < len; i += 3) {
        const b0 = bytes[i];
        const b1 = i + 1 < len ? bytes[i + 1] : 0;
        const b2 = i + 2 < len ? bytes[i + 2] : 0;
        chunks.push(
            B64_CHARS[b0 >> 2] +
            B64_CHARS[((b0 & 3) << 4) | (b1 >> 4)] +
            (i + 1 < len ? B64_CHARS[((b1 & 15) << 2) | (b2 >> 6)] : "=") +
            (i + 2 < len ? B64_CHARS[b2 & 63] : "=")
        );
    }
    return chunks.join("");
}

export function base64ToBytes(b64: string): Uint8Array {
    const clean = (b64 || "").replace(/[^A-Za-z0-9+/=]/g, "");
    const len = clean.length;
    if (len === 0) return new Uint8Array(0);
    if (len % 4 !== 0) {
        throw new Error("Invalid base64 length");
    }
    let pad = 0;
    if (clean[len - 1] === "=") pad++;
    if (clean[len - 2] === "=") pad++;
    const outLen = Math.max(0, (len * 3) / 4 - pad);
    const out = new Uint8Array(outLen);
    let j = 0;
    for (let i = 0; i < len; i += 4) {
        const c0 = B64_CHARS.indexOf(clean[i]);
        const c1 = B64_CHARS.indexOf(clean[i + 1]);
        const c2 = clean[i + 2] === "=" ? 0 : B64_CHARS.indexOf(clean[i + 2]);
        const c3 = clean[i + 3] === "=" ? 0 : B64_CHARS.indexOf(clean[i + 3]);
        if (c0 < 0 || c1 < 0 || c2 < 0 || c3 < 0) {
            throw new Error("Invalid base64 character");
        }
        const n = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;
        if (j < outLen) out[j++] = (n >> 16) & 0xff;
        if (j < outLen) out[j++] = (n >> 8) & 0xff;
        if (j < outLen) out[j++] = n & 0xff;
    }
    return out;
}

function utf8ToBytes(str: string): Uint8Array {
    const out: number[] = [];
    for (let i = 0; i < str.length; i++) {
        let code = str.charCodeAt(i);
        if (code < 0x80) {
            out.push(code);
        } else if (code < 0x800) {
            out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
        } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < str.length) {
            const next = str.charCodeAt(++i);
            const cp = ((code - 0xd800) << 10) + (next - 0xdc00) + 0x10000;
            out.push(
                0xf0 | (cp >> 18),
                0x80 | ((cp >> 12) & 0x3f),
                0x80 | ((cp >> 6) & 0x3f),
                0x80 | (cp & 0x3f)
            );
        } else {
            out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
        }
    }
    return new Uint8Array(out);
}

function bytesToUtf8(bytes: Uint8Array): string {
    let out = "";
    let i = 0;
    while (i < bytes.length) {
        const b0 = bytes[i++];
        if (b0 < 0x80) {
            out += String.fromCharCode(b0);
        } else if ((b0 & 0xe0) === 0xc0 && i < bytes.length) {
            const b1 = bytes[i++] & 0x3f;
            out += String.fromCharCode(((b0 & 0x1f) << 6) | b1);
        } else if ((b0 & 0xf0) === 0xe0 && i + 1 < bytes.length) {
            const b1 = bytes[i++] & 0x3f;
            const b2 = bytes[i++] & 0x3f;
            out += String.fromCharCode(((b0 & 0x0f) << 12) | (b1 << 6) | b2);
        } else if ((b0 & 0xf8) === 0xf0 && i + 2 < bytes.length) {
            const b1 = bytes[i++] & 0x3f;
            const b2 = bytes[i++] & 0x3f;
            const b3 = bytes[i++] & 0x3f;
            const cp = (((b0 & 0x07) << 18) | (b1 << 12) | (b2 << 6) | b3) - 0x10000;
            out += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
        } else {
            out += "\uFFFD";
        }
    }
    return out;
}

export interface E2EEIdentityKeys {
    publicKey: string;
    secretKey: string;
    keyVersion: number;
    fingerprint: string;
}

export interface E2EEEncryptedPayload {
    v: number;
    alg: string;
    iv: string;
    ciphertext: string;
    keyVersion?: number;
}

export interface E2EEMessagePlaintext {
    content?: string;
    type?: string;
    attachement?: string | null;
    attachmentMeta?: {
        url?: string;
        name?: string;
        mimeType?: string;
        size?: number;
        resourceType?: "image" | "video" | "raw" | "audio";
        isHd?: boolean;
        isViewOnce?: boolean;
        fileKey?: string;
        fileNonce?: string;
    } | null;
    voiceUrl?: string | null;
    voiceDuration?: number;
    voiceFileKey?: string;
    voiceFileNonce?: string;
    location?: { latitude: number; longitude: number; label?: string } | null;
}

export interface E2EEConversationKeyEntry {
    userId: string;
    encryptedKey: string;
    nonce: string;
    senderPublicKey: string;
    keyVersion: number;
}

const IDENTITY_KEY_PREFIX = "bydrop_e2ee_identity_";
const CONV_KEY_PREFIX = "bydrop_e2ee_convkey_";
const identityCache = new Map<string, E2EEIdentityKeys>();
const convKeyCache = new Map<string, string>();
const publicKeyCache = new Map<string, { publicKey: string; keyVersion: number; fingerprint: string }>();

// Track in-flight key requests to prevent duplicate requests and enable coordinated waiting
// Using Promise coalescing: all concurrent callers share the same Promise
const inFlightKeyRequests = new Map<string, Promise<string | null>>();

export function clearE2EESessionCaches(): void {
    identityCache.clear();
    convKeyCache.clear();
    publicKeyCache.clear();
    inFlightKeyRequests.clear();
}

// Default retry parameters for key acquisition
const KEY_RETRY_MAX_ATTEMPTS = 5;
const KEY_RETRY_BASE_DELAY_MS = 500;
const KEY_RETRY_MAX_DELAY_MS = 10000;

export function computePublicKeyFingerprint(publicKeyB64: string): string {
    try {
        const hash = nacl.hash(base64ToBytes(publicKeyB64));
        const groups: string[] = [];
        for (let i = 0; i < 16; i += 2) {
            const val = ((hash[i] << 8) | hash[i + 1]).toString(16).padStart(4, "0").toUpperCase();
            groups.push(val);
        }
        return groups.join(" ");
    } catch {
        return "";
    }
}

export function computeSafetyNumber(
    myUserId: string,
    myPublicKeyB64: string,
    theirUserId: string,
    theirPublicKeyB64: string
): string {
    try {
        const pair = [
            { id: myUserId, pub: myPublicKeyB64 },
            { id: theirUserId, pub: theirPublicKeyB64 },
        ].sort((a, b) => a.id.localeCompare(b.id));
        const input = `${pair[0].id}|${pair[0].pub}|${pair[1].id}|${pair[1].pub}`;
        const digest = nacl.hash(utf8ToBytes(input));
        const chunks: string[] = [];
        for (let i = 0; i < 12; i++) {
            const idx = i * 4;
            const num =
                ((digest[idx] << 24) | (digest[idx + 1] << 16) | (digest[idx + 2] << 8) | digest[idx + 3]) >>> 0;
            chunks.push(String(num % 100000).padStart(5, "0"));
        }
        return chunks.join(" ");
    } catch {
        return "";
    }
}

export async function hasLocalIdentityKey(userId: string): Promise<boolean> {
    if (!userId) return false;
    if (identityCache.has(userId)) return true;
    const storageKey = `${IDENTITY_KEY_PREFIX}${userId}`;
    const raw = await getSecureItem(storageKey, storageKey);
    if (!raw) return false;
    try {
        const parsed = JSON.parse(raw) as Partial<E2EEIdentityKeys>;
        return Boolean(parsed?.publicKey && parsed?.secretKey);
    } catch {
        return false;
    }
}

export async function checkServerBackupAvailable(token?: string | null): Promise<boolean> {
    try {
        const authToken = token || (await getAuthToken());
        if (!authToken) return false;
        const res = await axios.get(`${API_URL}/api/e2ee/backup`, {
            headers: { Authorization: `Bearer ${authToken}` },
            timeout: 10000,
        });
        const backup = res.data?.data?.keyBackup;
        return Boolean(backup?.ciphertext && backup?.nonce && backup?.salt);
    } catch {
        return false;
    }
}

export async function ensureIdentityKeyPair(userId: string): Promise<E2EEIdentityKeys> {
    ensurePrng();
    const cached = identityCache.get(userId);
    if (cached) return cached;

    const storageKey = `${IDENTITY_KEY_PREFIX}${userId}`;
    const raw = await getSecureItem(storageKey, storageKey);
    if (raw) {
        try {
            const parsed = JSON.parse(raw) as E2EEIdentityKeys;
            if (parsed.publicKey && parsed.secretKey) {
                if (!parsed.fingerprint) {
                    parsed.fingerprint = computePublicKeyFingerprint(parsed.publicKey);
                }
                identityCache.set(userId, parsed);
                return parsed;
            }
        } catch {
            // regenerate below
        }
    }

    const kp = nacl.box.keyPair();
    const publicKey = bytesToBase64(kp.publicKey);
    const secretKey = bytesToBase64(kp.secretKey);
    const keys: E2EEIdentityKeys = {
        publicKey,
        secretKey,
        keyVersion: 1,
        fingerprint: computePublicKeyFingerprint(publicKey),
    };
    await setSecureItem(storageKey, JSON.stringify(keys));
    identityCache.set(userId, keys);
    return keys;
}

export async function publishMyPublicKey(
    userId: string,
    token?: string | null,
    options?: { rotateIfConflict?: boolean }
): Promise<E2EEIdentityKeys> {
    const keys = await ensureIdentityKeyPair(userId);
    const authToken = token || (await getAuthToken());
    if (!authToken) return keys;
    try {
        await axios.put(
            `${API_URL}/api/e2ee/keys`,
            {
                publicKey: keys.publicKey,
                keyVersion: keys.keyVersion,
                fingerprint: keys.fingerprint,
            },
            {
                headers: { Authorization: `Bearer ${authToken}` },
                timeout: 10000,
            }
        );
    } catch (err: any) {
        if (options?.rotateIfConflict && err?.response?.status === 409) {
            const serverVersion = Number(err.response?.data?.data?.keyVersion) || keys.keyVersion;
            const nextVersion = Math.max(serverVersion, keys.keyVersion) + 1;
            const rotated: E2EEIdentityKeys = { ...keys, keyVersion: nextVersion };
            const storageKey = `${IDENTITY_KEY_PREFIX}${userId}`;
            await setSecureItem(storageKey, JSON.stringify(rotated));
            identityCache.set(userId, rotated);
            await axios.put(
                `${API_URL}/api/e2ee/keys`,
                {
                    publicKey: rotated.publicKey,
                    keyVersion: rotated.keyVersion,
                    fingerprint: rotated.fingerprint,
                },
                {
                    headers: { Authorization: `Bearer ${authToken}` },
                    timeout: 10000,
                }
            ).catch((retryErr) => {
                console.warn("E2EE key rotation publish failed:", retryErr?.message || retryErr);
            });
            return rotated;
        }
        // 409 during normal login simply means our same/higher version key is already published
        if (err?.response?.status !== 409) {
            console.warn("E2EE key publish failed:", err?.message || err);
        }
    }
    return keys;
}

export async function fetchBatchPublicKeys(
    userIds: string[],
    token?: string | null
): Promise<Record<string, { publicKey: string; keyVersion: number; fingerprint: string }>> {
    const missing = userIds.filter((id) => id && !publicKeyCache.has(id));
    if (missing.length > 0) {
        const authToken = token || (await getAuthToken());
        if (authToken) {
            try {
                const res = await axios.post(
                    `${API_URL}/api/e2ee/keys/batch`,
                    { userIds: missing },
                    { headers: { Authorization: `Bearer ${authToken}` }, timeout: 10000 }
                );
                const map = res.data?.data || {};
                for (const [uid, info] of Object.entries<any>(map)) {
                    if (info?.publicKey) {
                        publicKeyCache.set(uid, info);
                    }
                }
            } catch {
                // fallback to whatever is cached
            }
        }
    }
    const result: Record<string, { publicKey: string; keyVersion: number; fingerprint: string }> = {};
    for (const id of userIds) {
        const entry = publicKeyCache.get(id);
        if (entry) result[id] = entry;
    }
    return result;
}

export function seedPublicKeyCache(participants: any[]) {
    for (const p of participants || []) {
        const id = p?._id?.toString?.() || p?.id?.toString?.();
        if (id && p?.e2eePublicKey) {
            publicKeyCache.set(id, {
                publicKey: p.e2eePublicKey,
                keyVersion: p.e2eeKeyVersion || 1,
                fingerprint: p.e2eeKeyFingerprint || computePublicKeyFingerprint(p.e2eePublicKey),
            });
        }
    }
}

export async function clearCachedConversationKey(
    conversationId: string,
    myUserId: string,
    keyVersion: number = 1
): Promise<void> {
    const cacheKey = `${CONV_KEY_PREFIX}${myUserId}_${conversationId}_v${keyVersion}`;
    convKeyCache.delete(cacheKey);
    await deleteSecureItem(cacheKey, cacheKey).catch(() => {});
}

export async function fetchConversationKeysFromServer(
    conversationId: string
): Promise<{ e2eeKeyVersion: number; encryptedKeys: E2EEConversationKeyEntry[] } | null> {
    const token = await getAuthToken();
    if (!token) return null;
    try {
        const res = await axios.get(`${API_URL}/api/e2ee/conversations/${conversationId}/keys`, {
            headers: { Authorization: `Bearer ${token}` },
            timeout: 10000,
        });
        if (res.data?.success && res.data?.data) {
            return {
                e2eeKeyVersion: res.data.data.e2eeKeyVersion || 1,
                encryptedKeys: Array.isArray(res.data.data.encryptedKeys) ? res.data.data.encryptedKeys : [],
            };
        }
    } catch {
        // ignore network errors
    }
    return null;
}

/**
 * Helper to calculate exponential backoff delay with jitter
 */
function calculateRetryDelay(attempt: number): number {
    const expDelay = Math.min(KEY_RETRY_BASE_DELAY_MS * Math.pow(2, attempt), KEY_RETRY_MAX_DELAY_MS);
    const jitter = Math.random() * 0.5 * KEY_RETRY_BASE_DELAY_MS;
    return expDelay + jitter;
}

/**
 * Helper to wrap the conversation key for a specific peer
 */
async function wrapKeyForPeer(
    conversationId: string,
    myUserId: string,
    peerUserId: string,
    peerPublicKeyB64: string,
    convKeyBytes: Uint8Array,
    mySecretBytes: Uint8Array,
    myKeys: { publicKey: string; secretKey: string; keyVersion: number },
    keyVersion: number = 1
): Promise<E2EEConversationKeyEntry | null> {
    try {
        const peerPubBytes = base64ToBytes(peerPublicKeyB64);
        if (peerPubBytes.length !== nacl.box.publicKeyLength || mySecretBytes.length !== nacl.box.secretKeyLength) {
            return null;
        }
        const nonce = nacl.randomBytes(nacl.box.nonceLength);
        const boxed = nacl.box(convKeyBytes, nonce, peerPubBytes, mySecretBytes);
        return {
            userId: peerUserId,
            encryptedKey: bytesToBase64(boxed),
            nonce: bytesToBase64(nonce),
            senderPublicKey: myKeys.publicKey,
            keyVersion,
        };
    } catch {
        return null;
    }
}

/**
 * Emit a request for wrapped conversation key to peers
 * Uses the socket connection directly to emit the event
 */
function emitRequestConversationKey(conversationId: string): void {
    try {
        const socket = getSocket();
        if (socket?.connected) {
            socket.emit("e2ee:requestConversationKey", { conversationId });
        }
    } catch {
        // Socket may not be available
    }
}

/**
 * Request wrapped conversation key from peers via server broadcast
 * Returns a promise that resolves when at least one wrapped key is available
 */
async function requestWrappedKeyFromPeers(
    conversationId: string,
    myUserId: string,
    participants: any[],
    timeoutMs: number = 15000
): Promise<string | null> {
    return new Promise((resolve) => {
        const startTime = Date.now();
        const checkInterval = 300;

        const checkAndResolve = async () => {
            // Try to get fresh keys from server
            const serverKeys = await fetchConversationKeysFromServer(conversationId);
            if (serverKeys?.encryptedKeys) {
                const myEntry = serverKeys.encryptedKeys.find(
                    (e) => String(e.userId) === String(myUserId)
                );
                if (myEntry) {
                    const myKeys = await ensureIdentityKeyPair(myUserId);
                    try {
                        const encKeyBytes = base64ToBytes(myEntry.encryptedKey);
                        const nonceBytes = base64ToBytes(myEntry.nonce);
                        const senderPubBytes = base64ToBytes(myEntry.senderPublicKey);
                        const mySecBytes = base64ToBytes(myKeys.secretKey);
                        if (
                            nonceBytes.length !== nacl.box.nonceLength ||
                            senderPubBytes.length !== nacl.box.publicKeyLength ||
                            mySecBytes.length !== nacl.box.secretKeyLength ||
                            encKeyBytes.length < 32 + nacl.box.overheadLength
                        ) {
                            throw new Error("Invalid key wrap parameters");
                        }
                        const unwrapped = nacl.box.open(
                            encKeyBytes,
                            nonceBytes,
                            senderPubBytes,
                            mySecBytes
                        );
                        if (unwrapped && unwrapped.length === 32) {
                            resolve(bytesToBase64(unwrapped));
                            return;
                        }
                    } catch {
                        // Continue polling
                    }
                }
            }

            if (Date.now() - startTime < timeoutMs) {
                setTimeout(checkAndResolve, checkInterval);
            } else {
                // Time out and resolve with null
                resolve(null);
            }
        };

        // Request peers to wrap the key
        emitRequestConversationKey(conversationId);
        checkAndResolve();
    });
}

export async function getOrCreateConversationKey(
    conversationId: string,
    myUserId: string,
    participants: any[],
    existingEncryptedKeys?: E2EEConversationKeyEntry[],
    keyVersion: number = 1,
    forceRefresh: boolean = false
): Promise<string | null> {
    ensurePrng();
    const cacheKey = `${CONV_KEY_PREFIX}${myUserId}_${conversationId}_v${keyVersion}`;

    // Return cached key if available (unless force refresh)
    if (!forceRefresh) {
        const mem = convKeyCache.get(cacheKey);
        if (mem) return mem;

        const stored = await getSecureItem(cacheKey, cacheKey);
        if (stored && base64ToBytes(stored).length === nacl.secretbox.keyLength) {
            convKeyCache.set(cacheKey, stored);
            return stored;
        }
    }

    // Check for in-flight request to prevent duplicate work - Promise coalescing
    // All concurrent callers share the same Promise automatically
    const inFlightKey = inFlightKeyRequests.get(cacheKey);
    if (inFlightKey) {
        return inFlightKey;
    }

    // Create new in-flight request Promise with automatic cleanup via finally
    const requestPromise = (async (): Promise<string | null> => {
        try {
            const myKeys = await ensureIdentityKeyPair(myUserId);

            // Fetch authoritative keys from server first — never silently generate a conflicting key on network failure
            let resolvedEncryptedKeys = existingEncryptedKeys;
            if (!Array.isArray(resolvedEncryptedKeys) || resolvedEncryptedKeys.length === 0) {
                const serverKeys = await fetchConversationKeysFromServer(conversationId);
                if (!serverKeys) {
                    return null;
                }
                resolvedEncryptedKeys = serverKeys.encryptedKeys;
            }

            // Try to unwrap my existing encrypted key
            if (Array.isArray(resolvedEncryptedKeys)) {
                const myEntry = resolvedEncryptedKeys.find(
                    (e) => String(e.userId) === String(myUserId) && (e.keyVersion || 1) === keyVersion
                ) || resolvedEncryptedKeys.find((e) => String(e.userId) === String(myUserId));

                if (myEntry) {
                    try {
                        const encKeyBytes = base64ToBytes(myEntry.encryptedKey);
                        const nonceBytes = base64ToBytes(myEntry.nonce);
                        const senderPubBytes = base64ToBytes(myEntry.senderPublicKey);
                        const mySecBytes = base64ToBytes(myKeys.secretKey);
                        if (
                            nonceBytes.length === nacl.box.nonceLength &&
                            senderPubBytes.length === nacl.box.publicKeyLength &&
                            mySecBytes.length === nacl.box.secretKeyLength &&
                            encKeyBytes.length >= 32 + nacl.box.overheadLength
                        ) {
                            const unwrapped = nacl.box.open(
                                encKeyBytes,
                                nonceBytes,
                                senderPubBytes,
                                mySecBytes
                            );
                            if (unwrapped && unwrapped.length === 32) {
                                const keyB64 = bytesToBase64(unwrapped);
                                convKeyCache.set(cacheKey, keyB64);
                                await setSecureItem(cacheKey, keyB64);

                                return keyB64;
                            }
                        }
                    } catch {
                        // Key mismatch or corrupted - continue to retry logic
                    }
                }

                // CRITICAL FIX: If other participants have keys but we don't have ours,
                // request wrapped key from peers via broadcast with retry
                if (resolvedEncryptedKeys.length > 0) {
                    const keyB64 = await requestWrappedKeyFromPeers(
                        conversationId,
                        myUserId,
                        participants
                    );
                    if (keyB64) {
                        convKeyCache.set(cacheKey, keyB64);
                        await setSecureItem(cacheKey, keyB64);
                        return keyB64;
                    }
                    // If still no key after timeout, return null
                    return null;
                }
            }

            // No existing key - generate a new conversation key
            seedPublicKeyCache(participants);
            const participantIds = (participants || [])
                .map((p: any) => (typeof p === "string" ? p : p?._id?.toString?.() || p?.id?.toString?.()))
                .filter(Boolean) as string[];
            if (!participantIds.includes(myUserId)) participantIds.push(myUserId);

            const pubMap = await fetchBatchPublicKeys(participantIds);
            pubMap[myUserId] = {
                publicKey: myKeys.publicKey,
                keyVersion: myKeys.keyVersion,
                fingerprint: myKeys.fingerprint,
            };

            const convKeyBytes = nacl.randomBytes(32);
            const convKeyB64 = bytesToBase64(convKeyBytes);
            const mySecretBytes = base64ToBytes(myKeys.secretKey);

            // Wrap the key for all OTHER participants (not for self - we already have the key locally)
            const wrappedEntries: E2EEConversationKeyEntry[] = [];
            for (const pid of participantIds) {
                // Skip self - we already have the conversation key and will store it locally
                if (pid === myUserId) continue;
                const peerPub = pubMap[pid]?.publicKey;
                if (!peerPub) continue;

                const entry = await wrapKeyForPeer(
                    conversationId,
                    myUserId,
                    pid,
                    peerPub,
                    convKeyBytes,
                    mySecretBytes,
                    myKeys,
                    keyVersion
                );
                if (entry) {
                    wrappedEntries.push(entry);
                }
            }

            // Also store our own entry (encrypted with our public key, decrypted with our secret key)
            // This allows the server to know we participate in the conversation
            const myEntry = await wrapKeyForPeer(
                conversationId,
                myUserId,
                myUserId,
                myKeys.publicKey,
                convKeyBytes,
                mySecretBytes,
                myKeys,
                keyVersion
            );
            if (myEntry) {
                wrappedEntries.push(myEntry);
            }

            if (wrappedEntries.length > 0) {
                const token = await getAuthToken();
                if (!token) return null;
                try {
                    const putRes = await axios.put(
                        `${API_URL}/api/e2ee/conversations/${conversationId}/keys`,
                        { encryptedKeys: wrappedEntries, keyVersion },
                        { headers: { Authorization: `Bearer ${token}` }, timeout: 10000 }
                    );
                    if (!putRes.data?.success) {
                        return null;
                    }
                } catch (uploadErr) {
                    console.warn("Failed to publish wrapped conversation keys:", uploadErr);
                    return null;
                }
            }

            convKeyCache.set(cacheKey, convKeyB64);
            await setSecureItem(cacheKey, convKeyB64);
            return convKeyB64;
        } catch (error) {
            throw error;
        }
    })();

    // Store the Promise for coalescing
    inFlightKeyRequests.set(cacheKey, requestPromise);

    // Clean up in-flight tracking when done
    return requestPromise.finally(() => {
        inFlightKeyRequests.delete(cacheKey);
    });
}

export async function wrapConversationKeyForPeer(
    conversationId: string,
    myUserId: string,
    peerUserId: string,
    peerPublicKeyB64: string,
    keyVersion: number = 1
): Promise<boolean> {
    ensurePrng();
    const cacheKey = `${CONV_KEY_PREFIX}${myUserId}_${conversationId}_v${keyVersion}`;
    const convKeyB64 = convKeyCache.get(cacheKey) || (await getSecureItem(cacheKey, cacheKey));
    if (!convKeyB64) return false;

    const myKeys = await ensureIdentityKeyPair(myUserId);
    const peerPubBytes = base64ToBytes(peerPublicKeyB64);
    const convKeyBytes = base64ToBytes(convKeyB64);
    const mySecretBytes = base64ToBytes(myKeys.secretKey);
    if (
        peerPubBytes.length !== nacl.box.publicKeyLength ||
        convKeyBytes.length !== nacl.secretbox.keyLength ||
        mySecretBytes.length !== nacl.box.secretKeyLength
    ) {
        return false;
    }
    const nonce = nacl.randomBytes(nacl.box.nonceLength);
    const boxed = nacl.box(convKeyBytes, nonce, peerPubBytes, mySecretBytes);
    const token = await getAuthToken();
    if (!token) return false;

    await axios.put(
        `${API_URL}/api/e2ee/conversations/${conversationId}/keys`,
        {
            encryptedKeys: [
                {
                    userId: peerUserId,
                    encryptedKey: bytesToBase64(boxed),
                    nonce: bytesToBase64(nonce),
                    senderPublicKey: myKeys.publicKey,
                    keyVersion,
                },
            ],
            keyVersion,
        },
        { headers: { Authorization: `Bearer ${token}` }, timeout: 10000 }
    );
    return true;
}

export function encryptMessagePayload(
    plaintext: E2EEMessagePlaintext,
    convKeyB64: string,
    keyVersion: number = 1
): E2EEEncryptedPayload {
    ensurePrng();
    const keyBytes = base64ToBytes(convKeyB64);
    if (keyBytes.length !== nacl.secretbox.keyLength) {
        throw new Error("Invalid E2EE conversation key length");
    }
    const nonce = nacl.randomBytes(nacl.secretbox.nonceLength);
    const msgBytes = utf8ToBytes(JSON.stringify(plaintext));
    const boxed = nacl.secretbox(msgBytes, nonce, keyBytes);
    return {
        v: 1,
        alg: "x25519-xsalsa20poly1305",
        iv: bytesToBase64(nonce),
        ciphertext: bytesToBase64(boxed),
        keyVersion,
    };
}

export function decryptMessagePayload(
    e2ee: E2EEEncryptedPayload,
    convKeyB64: string
): E2EEMessagePlaintext | null {
    try {
        if (!e2ee?.iv || !e2ee?.ciphertext || !convKeyB64) return null;
        if (e2ee.alg && e2ee.alg !== "x25519-xsalsa20poly1305") return null;
        const cipherBytes = base64ToBytes(e2ee.ciphertext);
        const nonceBytes = base64ToBytes(e2ee.iv);
        const keyBytes = base64ToBytes(convKeyB64);
        if (
            nonceBytes.length !== nacl.secretbox.nonceLength ||
            keyBytes.length !== nacl.secretbox.keyLength ||
            cipherBytes.length < nacl.secretbox.overheadLength
        ) {
            return null;
        }
        const opened = nacl.secretbox.open(cipherBytes, nonceBytes, keyBytes);
        if (!opened) return null;
        return JSON.parse(bytesToUtf8(opened)) as E2EEMessagePlaintext;
    } catch {
        return null;
    }
}

export function encryptBytesForE2EE(bytes: Uint8Array): {
    encryptedBytes: Uint8Array;
    fileKey: string;
    fileNonce: string;
} {
    ensurePrng();
    const key = nacl.randomBytes(32);
    const nonce = nacl.randomBytes(nacl.secretbox.nonceLength);
    const encryptedBytes = nacl.secretbox(bytes, nonce, key);
    return {
        encryptedBytes,
        fileKey: bytesToBase64(key),
        fileNonce: bytesToBase64(nonce),
    };
}

export function decryptBytesForE2EE(
    encryptedBytes: Uint8Array,
    fileKeyB64: string,
    fileNonceB64: string
): Uint8Array | null {
    try {
        const keyBytes = base64ToBytes(fileKeyB64);
        const nonceBytes = base64ToBytes(fileNonceB64);
        if (
            keyBytes.length !== nacl.secretbox.keyLength ||
            nonceBytes.length !== nacl.secretbox.nonceLength ||
            encryptedBytes.length < nacl.secretbox.overheadLength
        ) {
            return null;
        }
        return nacl.secretbox.open(encryptedBytes, nonceBytes, keyBytes);
    } catch {
        return null;
    }
}

/**
 * Derive a backup key using the legacy nacl.hash-based KDF (deprecated)
 * Kept for reading existing backups
 */
function deriveBackupKeyV1(passphrase: string, saltBytes: Uint8Array): Uint8Array {
    const passBytes = utf8ToBytes(passphrase);
    const combined = new Uint8Array(saltBytes.length + passBytes.length);
    combined.set(saltBytes, 0);
    combined.set(passBytes, saltBytes.length);
    let digest = nacl.hash(combined);
    for (let i = 0; i < KDF_ITERATIONS_V1; i++) {
        digest = nacl.hash(digest);
    }
    return digest.slice(0, 32);
}

/**
 * Derive a backup key using PBKDF2-like key stretching (OWASP-aligned, KDF v2)
 * Uses 100,000 iterations for strong key derivation on mobile devices
 * Approximate PBKDF2 using iterative SHA256 hashing
 */
async function deriveBackupKeyV2(passphrase: string, saltB64: string): Promise<Uint8Array> {
    const salt = base64ToBytes(saltB64);
    const passBytes = utf8ToBytes(passphrase);
    const iterations = KDF_ITERATIONS_V2;

    // Combine salt + password
    const saltedPassword = new Uint8Array(salt.length + passBytes.length);
    saltedPassword.set(salt, 0);
    saltedPassword.set(passBytes, salt.length);

    // Convert to string for hashing
    let hashBytes: Uint8Array = new Uint8Array(saltedPassword);

    // Iteratively hash (key stretching) - PBKDF2-like
    for (let i = 0; i < iterations; i++) {
        // Convert bytes to string
        const hashStr = Array.from(hashBytes).map(b => String.fromCharCode(b)).join('');
        const hashB64 = await Crypto.digestStringAsync(
            Crypto.CryptoDigestAlgorithm.SHA256,
            hashStr,
            { encoding: Crypto.CryptoEncoding.BASE64 }
        );
        hashBytes = base64ToBytes(hashB64);
    }

    return hashBytes.slice(0, 32);
}

async function deriveBackupKeyV3(passphrase: string, saltBytes: Uint8Array): Promise<Uint8Array> {
    const passBytes = utf8ToBytes(passphrase);
    const combined = new Uint8Array(saltBytes.length + passBytes.length);
    combined.set(saltBytes, 0);
    combined.set(passBytes, saltBytes.length);
    let digest = nacl.hash(combined);
    const stepInput = new Uint8Array(saltBytes.length + digest.length);
    stepInput.set(saltBytes, 0);
    const chunkSize = 2500;
    for (let i = 0; i < KDF_ITERATIONS_V3; i++) {
        stepInput.set(digest, saltBytes.length);
        digest = nacl.hash(stepInput);
        // Yield periodically so the UI thread stays responsive during backup/restore
        if (i > 0 && i % chunkSize === 0) {
            await new Promise((resolve) => setTimeout(resolve, 0));
        }
    }
    return digest.slice(0, 32);
}

/**
 * Derive backup key with automatic version detection
 * Supports v1 (legacy), v2 (PBKDF2-like legacy), and v3 (chunked salted SHA-512 stretching)
 */
async function deriveBackupKey(passphrase: string, saltBytes: Uint8Array, kdfVersion: number = 1): Promise<Uint8Array> {
    if (kdfVersion >= 3) {
        return await deriveBackupKeyV3(passphrase, saltBytes);
    }
    if (kdfVersion === 2) {
        // V2 uses salt as base64 string and returns PBKDF2-derived key
        return deriveBackupKeyV2(passphrase, bytesToBase64(saltBytes));
    }
    // V1: Legacy nacl.hash-based KDF
    return deriveBackupKeyV1(passphrase, saltBytes);
}

export async function backupMyKeyToServer(userId: string, passphrase: string, token?: string | null): Promise<boolean> {
    if (typeof passphrase !== "string" || passphrase.trim().length < 6) {
        throw new Error("Backup passphrase must be at least 6 characters.");
    }
    ensurePrng();
    const keys = await ensureIdentityKeyPair(userId);
    const salt = nacl.randomBytes(16);
    const kdfVersion = 3; // Chunked salted KDF v3
    const derivedKey = await deriveBackupKey(passphrase, salt, kdfVersion);
    const nonce = nacl.randomBytes(nacl.secretbox.nonceLength);
    const boxed = nacl.secretbox(base64ToBytes(keys.secretKey), nonce, derivedKey);

    const authToken = token || (await getAuthToken());
    if (!authToken) return false;

    const res = await axios.put(
        `${API_URL}/api/e2ee/backup`,
        {
            keyBackup: {
                ciphertext: bytesToBase64(boxed),
                nonce: bytesToBase64(nonce),
                salt: bytesToBase64(salt),
                kdfVersion,
            },
        },
        { headers: { Authorization: `Bearer ${authToken}` }, timeout: 10000 }
    );
    return Boolean(res.data?.success);
}

export async function restoreMyKeyFromServer(
    userId: string,
    passphrase: string,
    token?: string | null
): Promise<boolean> {
    const authToken = token || (await getAuthToken());
    if (!authToken) return false;
    const res = await axios.get(`${API_URL}/api/e2ee/backup`, {
        headers: { Authorization: `Bearer ${authToken}` },
        timeout: 10000,
    });
    const backup = res.data?.data?.keyBackup;
    const publicKey = res.data?.data?.publicKey;
    const keyVersion = res.data?.data?.keyVersion || 1;
    const kdfVersion = backup?.kdfVersion || 1;
    if (!backup?.ciphertext || !backup?.nonce || !backup?.salt || !publicKey) return false;
    if (
        base64ToBytes(publicKey).length !== nacl.box.publicKeyLength ||
        base64ToBytes(backup.nonce).length !== nacl.secretbox.nonceLength ||
        base64ToBytes(backup.salt).length < 16
    ) {
        return false;
    }

    const derivedKey = await deriveBackupKey(passphrase, base64ToBytes(backup.salt), kdfVersion);
    const secretBytes = nacl.secretbox.open(
        base64ToBytes(backup.ciphertext),
        base64ToBytes(backup.nonce),
        derivedKey
    );
    if (!secretBytes || secretBytes.length !== 32) return false;

    const restored: E2EEIdentityKeys = {
        publicKey,
        secretKey: bytesToBase64(secretBytes),
        keyVersion,
        fingerprint: computePublicKeyFingerprint(publicKey),
    };
    await setSecureItem(`${IDENTITY_KEY_PREFIX}${userId}`, JSON.stringify(restored));
    identityCache.set(userId, restored);
    return true;
}

export function generateCallEncryptionCredentials(): { e2eeMediaKey: string; e2eeMediaSalt: string } {
    ensurePrng();
    return {
        e2eeMediaKey: bytesToBase64(nacl.randomBytes(32)),
        e2eeMediaSalt: bytesToBase64(nacl.randomBytes(32)),
    };
}
