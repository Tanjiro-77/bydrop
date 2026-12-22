/**
 * frontend/utils/broadcastStorage.ts
 *
 * Persistent local storage for E2EE Broadcast Lists (2-50 non-blocked contacts per list).
 * Stored per signed-in user in AsyncStorage so recipients stay local and private.
 */

import AsyncStorage from "@react-native-async-storage/async-storage";

export const MIN_BROADCAST_RECIPIENTS = 2;
export const MAX_BROADCAST_RECIPIENTS = 50;
export const MAX_BROADCAST_LISTS = 25;

export interface BroadcastRecipient {
    id: string;
    name: string;
    avatar?: string | null;
    publicKey?: string | null;
}

export interface BroadcastList {
    id: string;
    name: string;
    recipients: BroadcastRecipient[];
    createdAt: number;
    updatedAt: number;
    lastSentAt?: number;
    sentCount: number;
}

function getStorageKey(userId?: string | null): string {
    const clean = (userId || "default").trim() || "default";
    return `@bydrop_broadcast_lists_${clean}`;
}

export async function getBroadcastLists(userId?: string | null): Promise<BroadcastList[]> {
    try {
        const raw = await AsyncStorage.getItem(getStorageKey(userId));
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        return parsed
            .filter(
                (item) =>
                    item &&
                    typeof item.id === "string" &&
                    typeof item.name === "string" &&
                    Array.isArray(item.recipients)
            )
            .sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0));
    } catch {
        return [];
    }
}

async function persistLists(userId: string | null | undefined, lists: BroadcastList[]): Promise<void> {
    await AsyncStorage.setItem(getStorageKey(userId), JSON.stringify(lists.slice(0, MAX_BROADCAST_LISTS)));
}

export async function saveBroadcastList(
    userId: string | null | undefined,
    params: { id?: string; name: string; recipients: BroadcastRecipient[] }
): Promise<{ ok: boolean; list?: BroadcastList; lists: BroadcastList[]; msg?: string }> {
    const cleanName = params.name.trim().slice(0, 48);
    if (!cleanName) {
        const current = await getBroadcastLists(userId);
        return { ok: false, lists: current, msg: "Please enter a name for this broadcast list." };
    }

    const dedupedMap = new Map<string, BroadcastRecipient>();
    for (const r of params.recipients) {
        if (r?.id && !dedupedMap.has(String(r.id))) {
            dedupedMap.set(String(r.id), {
                id: String(r.id),
                name: String(r.name || "Contact").slice(0, 60),
                avatar: r.avatar || null,
                publicKey: r.publicKey || null,
            });
        }
    }
    const recipients = Array.from(dedupedMap.values());
    if (recipients.length < MIN_BROADCAST_RECIPIENTS) {
        const current = await getBroadcastLists(userId);
        return {
            ok: false,
            lists: current,
            msg: `Select at least ${MIN_BROADCAST_RECIPIENTS} contacts for a broadcast list.`,
        };
    }
    if (recipients.length > MAX_BROADCAST_RECIPIENTS) {
        const current = await getBroadcastLists(userId);
        return {
            ok: false,
            lists: current,
            msg: `Broadcast lists support up to ${MAX_BROADCAST_RECIPIENTS} contacts.`,
        };
    }

    const existing = await getBroadcastLists(userId);
    const now = Date.now();
    let updatedList: BroadcastList;

    const existingIdx = params.id ? existing.findIndex((l) => l.id === params.id) : -1;
    let nextLists: BroadcastList[];

    if (existingIdx >= 0) {
        const prev = existing[existingIdx];
        updatedList = {
            ...prev,
            name: cleanName,
            recipients,
            updatedAt: now,
        };
        nextLists = existing.map((l, i) => (i === existingIdx ? updatedList : l));
    } else {
        if (existing.length >= MAX_BROADCAST_LISTS) {
            return {
                ok: false,
                lists: existing,
                msg: `Maximum of ${MAX_BROADCAST_LISTS} broadcast lists reached.`,
            };
        }
        updatedList = {
            id: `bcast_${now}_${Math.random().toString(36).slice(2, 7)}`,
            name: cleanName,
            recipients,
            createdAt: now,
            updatedAt: now,
            sentCount: 0,
        };
        nextLists = [updatedList, ...existing];
    }

    await persistLists(userId, nextLists);
    return { ok: true, list: updatedList, lists: nextLists };
}

export async function deleteBroadcastList(
    userId: string | null | undefined,
    listId: string
): Promise<BroadcastList[]> {
    const existing = await getBroadcastLists(userId);
    const next = existing.filter((l) => l.id !== listId);
    await persistLists(userId, next);
    return next;
}

let broadcastWriteQueue: Promise<unknown> = Promise.resolve();

export async function markBroadcastListSent(
    userId: string | null | undefined,
    listId: string,
    sentDelta: number = 1
): Promise<BroadcastList[]> {
    return new Promise((resolve) => {
        broadcastWriteQueue = broadcastWriteQueue.then(async () => {
            const existing = await getBroadcastLists(userId);
            const now = Date.now();
            const next = existing.map((l) =>
                l.id === listId
                    ? {
                          ...l,
                          lastSentAt: now,
                          updatedAt: now,
                          sentCount: (l.sentCount || 0) + Math.max(0, sentDelta),
                      }
                    : l
            );
            await persistLists(userId, next);
            resolve(next);
        });
    });
}
