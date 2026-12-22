/**
 * frontend/utils/secureStore.ts
 *
 * Hardware-backed secure storage utility for auth tokens, E2EE keys, and salted PIN hashes.
 * Uses expo-secure-store (Android Keystore / iOS Keychain) with automatic one-time migration
 * from legacy AsyncStorage keys.
 */

import * as SecureStore from "expo-secure-store";
import type { KeychainAccessibilityConstant } from "expo-secure-store";
import { Platform } from "react-native";
import * as Crypto from "expo-crypto";
import nacl from "tweetnacl";

const MIGRATION_COMPLETED_KEY = "bydrop_secure_store_migrated_v2";
const TOKEN_MIGRATED_KEY = "bydrop_token_migrated_to_secure_store";

const AUTH_TOKEN_KEY = "bydrop_auth_token";
const USER_ID_KEY = "bydrop_user_id";
const LEGACY_TOKEN_KEY = "token";
const PIN_STORAGE_KEY_PREFIX = "@bydrop_vault_pin";

const PIN_KDF_ROUNDS = 5000;
const PIN_V2_PREFIX = "v2$";

let cachedAuthToken: string | null = null;

function defaultStoreOptions(): SecureStore.SecureStoreOptions {
  return {
    keychainAccessible: Platform.select({
      ios: SecureStore.WHEN_UNLOCKED,
      android: SecureStore.AFTER_FIRST_UNLOCK,
      default: SecureStore.WHEN_UNLOCKED,
    }),
  };
}

function sanitizeSecureKey(rawKey: string): string {
  // expo-secure-store keys only permit alphanumeric, '.', '-', and '_'
  return rawKey.replace(/[^a-zA-Z0-9._-]/g, "_");
}

function bytesToBase64(bytes: Uint8Array): string {
  const chunks: string[] = [];
  const len = bytes.length;
  const B64_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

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

function constantTimeCompare(a: string, b: string): boolean {
  if (a.length !== b.length) {
    return false;
  }
  let result = 0;
  for (let i = 0; i < a.length; i++) {
    result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return result === 0;
}

export type SecureStorageOptions = {
  authenticationPromptTitle?: string;
  keychainAccessible?: KeychainAccessibilityConstant;
};

/**
 * Store a sensitive string in hardware-backed SecureStore (Android Keystore / iOS Keychain).
 */
export async function setSecureItem(key: string, value: string): Promise<void> {
  const safeKey = sanitizeSecureKey(key);
  if (Platform.OS === "web") {
    const AsyncStorage = (await import("@react-native-async-storage/async-storage")).default;
    await AsyncStorage.setItem(safeKey, value);
    return;
  }
  await SecureStore.setItemAsync(safeKey, value, defaultStoreOptions());
}

/**
 * Retrieve a sensitive string from SecureStore, transparently migrating from a legacy AsyncStorage key if present.
 */
export async function getSecureItem(
  key: string,
  legacyAsyncStorageKey?: string
): Promise<string | null> {
  const safeKey = sanitizeSecureKey(key);
  if (Platform.OS === "web") {
    const AsyncStorage = (await import("@react-native-async-storage/async-storage")).default;
    return await AsyncStorage.getItem(safeKey);
  }

  try {
    const existing = await SecureStore.getItemAsync(safeKey);
    if (existing !== null) {
      return existing;
    }
  } catch {
    // Continue to migration check
  }

  if (legacyAsyncStorageKey) {
    try {
      const AsyncStorage = (await import("@react-native-async-storage/async-storage")).default;
      const legacyVal = await AsyncStorage.getItem(legacyAsyncStorageKey);
      if (legacyVal !== null) {
        await SecureStore.setItemAsync(safeKey, legacyVal, defaultStoreOptions());
        await AsyncStorage.removeItem(legacyAsyncStorageKey).catch(() => {});
        return legacyVal;
      }
    } catch {
      // Ignore migration errors
    }
  }

  return null;
}

/**
 * Remove a sensitive string from SecureStore (and optionally an old AsyncStorage key).
 */
export async function deleteSecureItem(
  key: string,
  legacyAsyncStorageKey?: string
): Promise<void> {
  const safeKey = sanitizeSecureKey(key);
  if (Platform.OS === "web") {
    const AsyncStorage = (await import("@react-native-async-storage/async-storage")).default;
    await AsyncStorage.removeItem(safeKey).catch(() => {});
    return;
  }

  await SecureStore.deleteItemAsync(safeKey).catch(() => {});
  if (legacyAsyncStorageKey) {
    const AsyncStorage = (await import("@react-native-async-storage/async-storage")).default;
    await AsyncStorage.removeItem(legacyAsyncStorageKey).catch(() => {});
  }
}

/**
 * Securely store the active JWT auth token in hardware-backed SecureStore.
 */
export async function storeAuthToken(token: string, userId: string): Promise<void> {
  cachedAuthToken = token;
  try {
    await setSecureItem(AUTH_TOKEN_KEY, token);
    if (userId) {
      await setSecureItem(USER_ID_KEY, userId);
    }
    // Ensure no plaintext token remains in AsyncStorage
    const AsyncStorage = (await import("@react-native-async-storage/async-storage")).default;
    await AsyncStorage.removeItem(LEGACY_TOKEN_KEY).catch(() => {});
  } catch (error) {
    console.warn("Failed to store auth token in secure storage:", error);
  }
}

/**
 * Retrieve the auth token from SecureStore (migrating from legacy AsyncStorage if needed).
 */
export async function getAuthToken(): Promise<string | null> {
  if (cachedAuthToken) {
    return cachedAuthToken;
  }
  try {
    const token = await getSecureItem(AUTH_TOKEN_KEY, LEGACY_TOKEN_KEY);
    if (token) {
      cachedAuthToken = token;
    }
    return token;
  } catch (error) {
    console.warn("Failed to retrieve auth token from secure storage:", error);
    return null;
  }
}

/**
 * Remove the auth token from SecureStore and legacy AsyncStorage.
 */
export async function removeAuthToken(): Promise<void> {
  cachedAuthToken = null;
  try {
    await deleteSecureItem(AUTH_TOKEN_KEY, LEGACY_TOKEN_KEY);
    await deleteSecureItem(USER_ID_KEY);
  } catch (error) {
    console.warn("Failed to remove auth token from secure storage:", error);
  }
}

export async function getStoredUserId(): Promise<string | null> {
  try {
    return await getSecureItem(USER_ID_KEY);
  } catch {
    return null;
  }
}

export async function isMigrationCompleted(): Promise<boolean> {
  try {
    const completed = await getSecureItem(MIGRATION_COMPLETED_KEY);
    return completed === "true";
  } catch {
    return false;
  }
}

export async function markMigrationCompleted(): Promise<void> {
  try {
    await setSecureItem(MIGRATION_COMPLETED_KEY, "true");
  } catch (error) {
    console.warn("Failed to mark migration completed:", error);
  }
}

export async function isTokenMigrated(): Promise<boolean> {
  try {
    const migrated = await getSecureItem(TOKEN_MIGRATED_KEY);
    return migrated === "true";
  } catch {
    return false;
  }
}

export async function markTokenMigrated(): Promise<void> {
  try {
    await setSecureItem(TOKEN_MIGRATED_KEY, "true");
  } catch (error) {
    console.warn("Failed to mark token migrated:", error);
  }
}

export async function migrateAuthToken(): Promise<boolean> {
  if (await isTokenMigrated()) {
    return false;
  }

  try {
    const AsyncStorage = (await import("@react-native-async-storage/async-storage")).default;
    const legacyToken = await AsyncStorage.getItem(LEGACY_TOKEN_KEY);

    if (legacyToken) {
      await storeAuthToken(legacyToken, "");
      await markTokenMigrated();
      await AsyncStorage.removeItem(LEGACY_TOKEN_KEY).catch(() => {});
      return true;
    }

    return false;
  } catch (error) {
    console.warn("Auth token migration failed:", error);
    return false;
  }
}

export async function runMigrations(): Promise<void> {
  const migrationCompleted = await isMigrationCompleted();
  if (migrationCompleted) {
    return;
  }
  const migrated = await migrateAuthToken();
  if (migrated || !(await hasLegacyToken())) {
    await markMigrationCompleted();
  }
}

async function hasLegacyToken(): Promise<boolean> {
  try {
    const AsyncStorage = (await import("@react-native-async-storage/async-storage")).default;
    return Boolean(await AsyncStorage.getItem(LEGACY_TOKEN_KEY));
  } catch {
    return true;
  }
}

function pinSaltKey(userId: string): string {
  return `bydrop_pin_salt_${sanitizeSecureKey(userId || "default")}`;
}

function pinHashKey(userId: string): string {
  return `bydrop_pin_hash_${sanitizeSecureKey(userId || "default")}`;
}

function computePinHashV2(pin: string, saltB64: string): string {
  let digest = nacl.hash(utf8ToBytes(`${saltB64}:${pin}:bydrop_pin_v2`));
  for (let i = 0; i < PIN_KDF_ROUNDS; i++) {
    digest = nacl.hash(digest);
  }
  return `${PIN_V2_PREFIX}${bytesToBase64(digest.slice(0, 32))}`;
}

async function computeLegacyPinHashV1(pin: string, saltB64: string): Promise<string> {
  const firstHash = await Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    `${saltB64}:${pin}`,
    { encoding: Crypto.CryptoEncoding.BASE64 }
  );
  return await Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    firstHash,
    { encoding: Crypto.CryptoEncoding.BASE64 }
  );
}

/**
 * Store a salted, stretched hash of the 4-digit App Lock / Vault PIN in SecureStore.
 */
export async function storeUserPin(pin: string, userId: string): Promise<void> {
  const saltBytes = Crypto.getRandomBytes(32);
  const saltB64 = bytesToBase64(saltBytes);
  const hash = computePinHashV2(pin, saltB64);

  await setSecureItem(pinSaltKey(userId), saltB64);
  await setSecureItem(pinHashKey(userId), hash);

  // Clean up any legacy plaintext PIN in AsyncStorage
  try {
    const AsyncStorage = (await import("@react-native-async-storage/async-storage")).default;
    await AsyncStorage.removeItem(`${PIN_STORAGE_KEY_PREFIX}_${userId}`).catch(() => {});
    if (!userId) {
      await AsyncStorage.removeItem(PIN_STORAGE_KEY_PREFIX).catch(() => {});
    }
  } catch {}
}

/**
 * Migrate any legacy plaintext PIN from AsyncStorage to salted SecureStore storage.
 */
export async function migratePinStorage(currentUserId: string): Promise<boolean> {
  const userKey = currentUserId || "default";
  const legacyPinKey = `${PIN_STORAGE_KEY_PREFIX}_${userKey}`;

  try {
    const existingHash = await getSecureItem(pinHashKey(userKey));
    const AsyncStorage = (await import("@react-native-async-storage/async-storage")).default;
    const legacyPin = await AsyncStorage.getItem(legacyPinKey);

    if (!legacyPin || !/^\d{4}$/.test(legacyPin)) {
      return false;
    }

    if (!existingHash) {
      await storeUserPin(legacyPin, userKey);
    }

    await AsyncStorage.removeItem(legacyPinKey).catch(() => {});
    await AsyncStorage.removeItem(PIN_STORAGE_KEY_PREFIX).catch(() => {});
    return true;
  } catch {
    return false;
  }
}

/**
 * Check whether a user has a configured App Lock / Vault PIN (migrating any legacy plaintext PIN).
 */
export async function hasUserPin(userId: string): Promise<boolean> {
  const uid = userId || "default";
  await migratePinStorage(uid);
  const storedHash = await getSecureItem(pinHashKey(uid));
  return Boolean(storedHash);
}

/**
 * Verify a PIN against the salted hash in SecureStore.
 * Supports legacy v1 double-SHA256 hashes and transparently upgrades them to v2.
 */
export async function verifyUserPin(pin: string, userId: string): Promise<boolean> {
  const uid = userId || "default";
  try {
    await migratePinStorage(uid);
    const [saltB64, storedHash] = await Promise.all([
      getSecureItem(pinSaltKey(uid)),
      getSecureItem(pinHashKey(uid)),
    ]);
    if (!saltB64 || !storedHash) {
      return false;
    }

    if (storedHash.startsWith(PIN_V2_PREFIX)) {
      const candidate = computePinHashV2(pin, saltB64);
      return constantTimeCompare(candidate, storedHash);
    }

    const legacyCandidate = await computeLegacyPinHashV1(pin, saltB64);
    const matched = constantTimeCompare(legacyCandidate, storedHash);
    if (matched) {
      // Upgrade hash to stronger stretched v2 format silently
      await storeUserPin(pin, uid).catch(() => {});
    }
    return matched;
  } catch {
    return false;
  }
}
