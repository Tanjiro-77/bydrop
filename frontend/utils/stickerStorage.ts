import AsyncStorage from "@react-native-async-storage/async-storage";

export const STICKER_PACKS_STORAGE_KEY = "@bydrop_sticker_packs_v1";
export const MAX_STICKER_PACKS = 5;
export const MAX_STICKERS_PER_PACK = 30;
export const MAX_STICKER_BYTES = 2 * 1024 * 1024; // 2 MB

export type StickerShapeMask = "circle" | "rounded" | "squircle" | "star" | "heart";

export interface CustomSticker {
    id: string;
    packId: string;
    imageUri: string;
    shape: StickerShapeMask;
    caption?: string;
    captionColor?: string;
    captionOutline?: boolean;
    mimeType: string;
    size: number;
    createdAt: number;
}

export interface CustomStickerPack {
    id: string;
    name: string;
    stickers: CustomSticker[];
    createdAt: number;
}

const DEFAULT_PACK: CustomStickerPack = {
    id: "pack_default",
    name: "My Stickers",
    stickers: [],
    createdAt: 0,
};

function sanitizePacks(raw: unknown): CustomStickerPack[] {
    if (!Array.isArray(raw) || raw.length === 0) {
        return [{ ...DEFAULT_PACK, stickers: [] }];
    }
    const cleaned = raw
        .filter((p): p is CustomStickerPack => Boolean(p && typeof p === "object" && p.id && p.name))
        .slice(0, MAX_STICKER_PACKS)
        .map((p) => ({
            id: String(p.id),
            name: String(p.name).trim().slice(0, 28) || "Stickers",
            createdAt: typeof p.createdAt === "number" ? p.createdAt : Date.now(),
            stickers: Array.isArray(p.stickers)
                ? p.stickers
                      .filter((s) => Boolean(s && typeof s === "object" && s.id && s.imageUri))
                      .slice(0, MAX_STICKERS_PER_PACK)
                : [],
        }));
    return cleaned.length > 0 ? cleaned : [{ ...DEFAULT_PACK, stickers: [] }];
}

export async function getStickerPacks(): Promise<CustomStickerPack[]> {
    try {
        const raw = await AsyncStorage.getItem(STICKER_PACKS_STORAGE_KEY);
        if (!raw) return [{ ...DEFAULT_PACK, stickers: [] }];
        return sanitizePacks(JSON.parse(raw));
    } catch {
        return [{ ...DEFAULT_PACK, stickers: [] }];
    }
}

async function saveStickerPacks(packs: CustomStickerPack[]): Promise<CustomStickerPack[]> {
    const clean = sanitizePacks(packs);
    await AsyncStorage.setItem(STICKER_PACKS_STORAGE_KEY, JSON.stringify(clean));
    return clean;
}

export async function createStickerPack(name: string): Promise<{ ok: boolean; packs: CustomStickerPack[]; pack?: CustomStickerPack; msg?: string }> {
    const packs = await getStickerPacks();
    if (packs.length >= MAX_STICKER_PACKS) {
        return { ok: false, packs, msg: `Maximum ${MAX_STICKER_PACKS} custom sticker packs allowed.` };
    }
    const cleanName = name.trim().slice(0, 28);
    if (!cleanName) {
        return { ok: false, packs, msg: "Enter a pack name." };
    }
    const nextPack: CustomStickerPack = {
        id: `pack_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: cleanName,
        stickers: [],
        createdAt: Date.now(),
    };
    const saved = await saveStickerPacks([...packs, nextPack]);
    return { ok: true, packs: saved, pack: nextPack };
}

export async function deleteStickerPack(packId: string): Promise<{ ok: boolean; packs: CustomStickerPack[]; msg?: string }> {
    const packs = await getStickerPacks();
    if (packs.length <= 1) {
        return { ok: false, packs, msg: "At least one sticker pack must remain." };
    }
    const filtered = packs.filter((p) => p.id !== packId);
    const saved = await saveStickerPacks(filtered);
    return { ok: true, packs: saved };
}

let stickerWriteQueue: Promise<unknown> = Promise.resolve();

export async function addStickerToPack(
    packId: string,
    sticker: Omit<CustomSticker, "id" | "packId" | "createdAt">
): Promise<{ ok: boolean; packs: CustomStickerPack[]; sticker?: CustomSticker; msg?: string }> {
    if (sticker.size > MAX_STICKER_BYTES) {
        return { ok: false, packs: await getStickerPacks(), msg: "Sticker image must be 2 MB or smaller." };
    }
    return new Promise((resolve) => {
        stickerWriteQueue = stickerWriteQueue.then(async () => {
            const packs = await getStickerPacks();
            const targetIdx = packs.findIndex((p) => p.id === packId);
            const resolvedIdx = targetIdx >= 0 ? targetIdx : 0;
            const targetPack = packs[resolvedIdx];
            if (targetPack.stickers.length >= MAX_STICKERS_PER_PACK) {
                resolve({
                    ok: false,
                    packs,
                    msg: `Each pack holds up to ${MAX_STICKERS_PER_PACK} stickers. Create another pack or remove one.`,
                });
                return;
            }

            const created: CustomSticker = {
                ...sticker,
                id: `stk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                packId: targetPack.id,
                createdAt: Date.now(),
            };

            const nextPacks = packs.map((p, idx) =>
                idx === resolvedIdx ? { ...p, stickers: [created, ...p.stickers] } : p
            );
            const saved = await saveStickerPacks(nextPacks);
            resolve({ ok: true, packs: saved, sticker: created });
        });
    });
}

export async function deleteStickerFromPack(packId: string, stickerId: string): Promise<CustomStickerPack[]> {
    const packs = await getStickerPacks();
    const nextPacks = packs.map((p) =>
        p.id === packId ? { ...p, stickers: p.stickers.filter((s) => s.id !== stickerId) } : p
    );
    return saveStickerPacks(nextPacks);
}

export async function estimateStickerStorageBytes(): Promise<number> {
    try {
        const raw = await AsyncStorage.getItem(STICKER_PACKS_STORAGE_KEY);
        if (!raw) return 0;
        return raw.length * 2; // UTF-16 byte estimate in AsyncStorage
    } catch {
        return 0;
    }
}
