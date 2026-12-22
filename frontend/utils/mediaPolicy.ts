/**
 * frontend/utils/mediaPolicy.ts
 *
 * Central policy helper enforcing Storage Manager preferences
 * (mobile/wifi auto-download rules & low-data call mode).
 */

import AsyncStorage from "@react-native-async-storage/async-storage";
import { STORAGE_PREFS_KEY } from "../services/preferencesService";

export interface StoragePolicyPrefs {
    mobilePhotos: boolean;
    mobileAudio: boolean;
    mobileDocs: boolean;
    wifiPhotos: boolean;
    wifiAudio: boolean;
    wifiDocs: boolean;
    lowDataCalls: boolean;
}

export const DEFAULT_STORAGE_POLICY: StoragePolicyPrefs = {
    mobilePhotos: true,
    mobileAudio: true,
    mobileDocs: false,
    wifiPhotos: true,
    wifiAudio: true,
    wifiDocs: true,
    lowDataCalls: false,
};

export async function getStoragePolicyPrefs(): Promise<StoragePolicyPrefs> {
    try {
        const raw = await AsyncStorage.getItem(STORAGE_PREFS_KEY);
        if (!raw) return { ...DEFAULT_STORAGE_POLICY };
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== "object") return { ...DEFAULT_STORAGE_POLICY };
        return {
            mobilePhotos: typeof parsed.mobilePhotos === "boolean" ? parsed.mobilePhotos : DEFAULT_STORAGE_POLICY.mobilePhotos,
            mobileAudio: typeof parsed.mobileAudio === "boolean" ? parsed.mobileAudio : DEFAULT_STORAGE_POLICY.mobileAudio,
            mobileDocs: typeof parsed.mobileDocs === "boolean" ? parsed.mobileDocs : DEFAULT_STORAGE_POLICY.mobileDocs,
            wifiPhotos: typeof parsed.wifiPhotos === "boolean" ? parsed.wifiPhotos : DEFAULT_STORAGE_POLICY.wifiPhotos,
            wifiAudio: typeof parsed.wifiAudio === "boolean" ? parsed.wifiAudio : DEFAULT_STORAGE_POLICY.wifiAudio,
            wifiDocs: typeof parsed.wifiDocs === "boolean" ? parsed.wifiDocs : DEFAULT_STORAGE_POLICY.wifiDocs,
            lowDataCalls: typeof parsed.lowDataCalls === "boolean" ? parsed.lowDataCalls : DEFAULT_STORAGE_POLICY.lowDataCalls,
        };
    } catch {
        return { ...DEFAULT_STORAGE_POLICY };
    }
}

export async function isLowDataCallsEnabled(): Promise<boolean> {
    const prefs = await getStoragePolicyPrefs();
    return Boolean(prefs.lowDataCalls);
}

/**
 * Estimates whether a media attachment should auto-fetch based on user storage policy.
 * Falls back to the stricter mobile rule when network transport is unknown.
 */
export async function shouldAutoDownloadMedia(
    kind: "photo" | "audio" | "doc",
    connectionKind: "wifi" | "cellular" | "unknown" = "unknown"
): Promise<boolean> {
    const prefs = await getStoragePolicyPrefs();
    const useWifi = connectionKind === "wifi";
    if (kind === "photo") return useWifi ? prefs.wifiPhotos : prefs.mobilePhotos;
    if (kind === "audio") return useWifi ? prefs.wifiAudio : prefs.mobileAudio;
    return useWifi ? prefs.wifiDocs : prefs.mobileDocs;
}
