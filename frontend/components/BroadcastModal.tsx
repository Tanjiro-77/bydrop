/**
 * frontend/components/BroadcastModal.tsx
 *
 * Phase 6: E2EE Broadcast Lists — Create/edit named lists of 2-50 non-blocked contacts,
 * and compose text, encrypted photos, or encrypted GIFs delivered individually as
 * 1-to-1 E2EE direct messages so recipients never see each other's identities or replies.
 */

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
    ActivityIndicator,
    KeyboardAvoidingView,
    Modal,
    Platform,
    ScrollView,
    StyleSheet,
    TextInput,
    TouchableOpacity,
    View,
} from "react-native";
import * as ImagePicker from "expo-image-picker";
import { Image } from "expo-image";
import * as Icons from "phosphor-react-native";
import { colors, radius, spacingX, spacingY } from "../constants/theme";
import { scale, verticalScale } from "../utils/styling";
import { hapticTap } from "../utils/haptics";
import Typo from "./Typo";
import Avatar from "./Avatar";
import { BubblyAlert } from "./BubblyAlert";
import { GifPickerModal, GifSelection } from "./GifPickerModal";
import {
    BroadcastList,
    BroadcastRecipient,
    deleteBroadcastList,
    getBroadcastLists,
    markBroadcastListSent,
    MAX_BROADCAST_RECIPIENTS,
    MIN_BROADCAST_RECIPIENTS,
    saveBroadcastList,
} from "../utils/broadcastStorage";
import {
    getBlockedUsers,
    getContacts,
    isSocketConnected,
    newConversation,
    newMessage,
    onMessageAck,
} from "../socket/socketEvents";
import {
    encryptMessagePayload,
    getOrCreateConversationKey,
    seedPublicKeyCache,
} from "../utils/e2ee";
import { uploadEncryptedFileToCloudinary } from "../services/imageService";
import { recordNetworkUsage } from "../utils/storageMetrics";
import { ConversationProps } from "../types";

interface BroadcastModalProps {
    visible: boolean;
    currentUser: { id?: string; name?: string; avatar?: string | null } | null;
    existingConversations?: ConversationProps[];
    initialMode?: "lists" | "create";
    onClose: () => void;
    onSentSuccess?: () => void;
}

type ModalView = "lists" | "edit" | "compose";

function resolveDirectConversation(
    convs: ConversationProps[],
    myId: string,
    peerId: string
): ConversationProps | undefined {
    return convs.find((c) => {
        if (c.type !== "direct") return false;
        const ids = (c.participants || []).map((p: any) => String(p?._id || p?.id || p));
        return ids.length === 2 && ids.includes(myId) && ids.includes(peerId);
    });
}

function createOrOpenDirectConversation(
    myId: string,
    peerId: string,
    timeoutMs: number = 9000
): Promise<{ success: boolean; data?: any; msg?: string }> {
    return new Promise((resolve) => {
        let settled = false;
        let timer: ReturnType<typeof setTimeout> | null = null;

        const handler = (res: any) => {
            if (settled) return;
            // Match response for this peer (or explicit failure)
            if (res?.success && res?.data?.type === "direct") {
                const pIds = (res.data.participants || []).map((p: any) =>
                    String(p?._id || p?.id || p)
                );
                if (pIds.includes(myId) && pIds.includes(peerId)) {
                    settled = true;
                    if (timer) clearTimeout(timer);
                    newConversation(handler, true);
                    resolve({ success: true, data: res.data });
                    return;
                }
            } else if (res && res.success === false) {
                settled = true;
                if (timer) clearTimeout(timer);
                newConversation(handler, true);
                resolve({ success: false, msg: res.msg || "Could not open conversation" });
            }
        };

        timer = setTimeout(() => {
            if (settled) return;
            settled = true;
            newConversation(handler, true);
            resolve({ success: false, msg: "Timed out opening direct chat" });
        }, timeoutMs);

        newConversation(handler);
        newConversation({ type: "direct", participants: [myId, peerId] });
    });
}

export const BroadcastModal: React.FC<BroadcastModalProps> = ({
    visible,
    currentUser,
    existingConversations = [],
    initialMode = "lists",
    onClose,
    onSentSuccess,
}) => {
    const myId = currentUser?.id ? String(currentUser.id) : "";

    const [view, setView] = useState<ModalView>(initialMode === "create" ? "edit" : "lists");
    const [lists, setLists] = useState<BroadcastList[]>([]);
    const [contacts, setContacts] = useState<any[]>([]);
    const [blockedIds, setBlockedIds] = useState<Set<string>>(new Set());
    const [loadingData, setLoadingData] = useState(false);

    // Edit / Create List states
    const [editingListId, setEditingListId] = useState<string | undefined>(undefined);
    const [listName, setListName] = useState("");
    const [selectedMap, setSelectedMap] = useState<Record<string, BroadcastRecipient>>({});
    const [contactSearch, setContactSearch] = useState("");
    const [savingList, setSavingList] = useState(false);

    // Compose states
    const [activeList, setActiveList] = useState<BroadcastList | null>(null);
    const [messageText, setMessageText] = useState("");
    const [pickedPhotoUri, setPickedPhotoUri] = useState<string | null>(null);
    const [pickedGifUrl, setPickedGifUrl] = useState<string | null>(null);
    const [showGifModal, setShowGifModal] = useState(false);
    const [isSending, setIsSending] = useState(false);
    const [sendProgress, setSendProgress] = useState<{ done: number; total: number } | null>(null);

    const hydrateData = useCallback(async () => {
        if (!myId) return;
        setLoadingData(true);
        try {
            const loadedLists = await getBroadcastLists(myId);
            setLists(loadedLists);
        } finally {
            setLoadingData(false);
        }

        const handleContacts = (res: any) => {
            getContacts(handleContacts, true);
            if (res?.success && Array.isArray(res.data)) {
                setContacts(res.data);
                seedPublicKeyCache(res.data);
            }
        };
        const handleBlocked = (res: any) => {
            getBlockedUsers(handleBlocked, true);
            if (res?.success && Array.isArray(res.data)) {
                const next = new Set<string>();
                for (const u of res.data) {
                    const uid = u?._id || u?.id || u;
                    if (uid) next.add(String(uid));
                }
                setBlockedIds(next);
            }
        };

        getContacts(handleContacts);
        getContacts(null);
        getBlockedUsers(handleBlocked);
        getBlockedUsers(null);
    }, [myId]);

    useEffect(() => {
        if (!visible) return;
        if (initialMode === "create") {
            setEditingListId(undefined);
            setListName("");
            setSelectedMap({});
            setContactSearch("");
            setView("edit");
        } else {
            setView("lists");
        }
        setMessageText("");
        setPickedPhotoUri(null);
        setPickedGifUrl(null);
        setSendProgress(null);
        hydrateData();
    }, [visible, initialMode, hydrateData]);

    const availableContacts = useMemo(() => {
        const q = contactSearch.trim().toLowerCase();
        return contacts.filter((c) => {
            const cid = String(c?._id || c?.id || "");
            if (!cid || cid === myId || blockedIds.has(cid)) return false;
            if (!q) return true;
            return (
                (c.name && String(c.name).toLowerCase().includes(q)) ||
                (c.email && String(c.email).toLowerCase().includes(q))
            );
        });
    }, [contacts, myId, blockedIds, contactSearch]);

    const selectedRecipients = useMemo(() => Object.values(selectedMap), [selectedMap]);

    const startCreateNew = () => {
        hapticTap("medium");
        setEditingListId(undefined);
        setListName("");
        setSelectedMap({});
        setContactSearch("");
        setView("edit");
    };

    const startEditList = (list: BroadcastList) => {
        hapticTap("light");
        setEditingListId(list.id);
        setListName(list.name);
        const map: Record<string, BroadcastRecipient> = {};
        for (const r of list.recipients) {
            if (!blockedIds.has(r.id)) map[r.id] = r;
        }
        setSelectedMap(map);
        setContactSearch("");
        setView("edit");
    };

    const toggleRecipient = (c: any) => {
        const cid = String(c?._id || c?.id || "");
        if (!cid) return;
        hapticTap("light");
        setSelectedMap((prev) => {
            const next = { ...prev };
            if (next[cid]) {
                delete next[cid];
                return next;
            }
            if (Object.keys(next).length >= MAX_BROADCAST_RECIPIENTS) {
                BubblyAlert.alert("Limit Reached", `Max ${MAX_BROADCAST_RECIPIENTS} contacts per broadcast list.`);
                return prev;
            }
            next[cid] = {
                id: cid,
                name: c.name || "Contact",
                avatar: c.avatar || null,
                publicKey: c.e2eePublicKey || null,
            };
            return next;
        });
    };

    const handleSaveList = async () => {
        if (savingList) return;
        setSavingList(true);
        try {
            const res = await saveBroadcastList(myId, {
                id: editingListId,
                name: listName,
                recipients: selectedRecipients,
            });
            if (!res.ok) {
                hapticTap("error");
                BubblyAlert.alert("Broadcast List", res.msg || "Could not save list.");
                return;
            }
            hapticTap("success");
            setLists(res.lists);
            setView("lists");
        } finally {
            setSavingList(false);
        }
    };

    const handleDeleteList = (list: BroadcastList) => {
        hapticTap("warning");
        BubblyAlert.alert(
            "Delete Broadcast List?",
            `Remove "${list.name}"? Existing 1-to-1 chats and messages will remain untouched.`,
            [
                { text: "Cancel", style: "cancel" },
                {
                    text: "Delete",
                    style: "destructive",
                    onPress: async () => {
                        const next = await deleteBroadcastList(myId, list.id);
                        setLists(next);
                        hapticTap("heavy");
                    },
                },
            ]
        );
    };

    const openComposer = (list: BroadcastList) => {
        hapticTap("medium");
        setActiveList(list);
        setMessageText("");
        setPickedPhotoUri(null);
        setPickedGifUrl(null);
        setSendProgress(null);
        setView("compose");
    };

    const pickPhotoForBroadcast = async () => {
        hapticTap("medium");
        try {
            const result = await ImagePicker.launchImageLibraryAsync({
                mediaTypes: ["images"],
                quality: 0.75,
            });
            if (!result.canceled && result.assets?.[0]?.uri) {
                setPickedPhotoUri(result.assets[0].uri);
                setPickedGifUrl(null);
            }
        } catch {
            BubblyAlert.alert("Error", "Could not open image gallery.");
        }
    };

    const handleSendBroadcast = async () => {
        if (!activeList || !myId || isSending) return;

        const cleanText = messageText.trim();
        if (!cleanText && !pickedPhotoUri && !pickedGifUrl) {
            hapticTap("error");
            BubblyAlert.alert("Empty Broadcast", "Type a message, pick a photo, or choose a GIF.");
            return;
        }

        if (!isSocketConnected()) {
            hapticTap("error");
            BubblyAlert.alert("Offline", "Reconnect to the network before sending an E2EE broadcast.");
            return;
        }

        const eligible = activeList.recipients.filter((r) => r.id && !blockedIds.has(r.id));
        if (eligible.length === 0) {
            BubblyAlert.alert("No Recipients", "All recipients in this list are currently blocked.");
            return;
        }

        setIsSending(true);
        setSendProgress({ done: 0, total: eligible.length });

        let delivered = 0;
        let skipped = activeList.recipients.length - eligible.length;
        let uploadedPhotoData: { url: string; fileKey: string; fileNonce: string; size: number } | null = null;

        try {
            if (pickedPhotoUri) {
                const up = await uploadEncryptedFileToCloudinary(pickedPhotoUri, "e2ee-broadcast");
                if (!up.success || !up.data?.url) {
                    hapticTap("error");
                    BubblyAlert.alert("Upload Failed", up.msg || "Could not encrypt and upload photo.");
                    setIsSending(false);
                    setSendProgress(null);
                    return;
                }
                uploadedPhotoData = up.data;
            }

            let totalBytesLogged = 0;
            let totalMediaBytesLogged = 0;

            for (let i = 0; i < eligible.length; i++) {
                const rec = eligible[i];
                try {
                    let conv: any = resolveDirectConversation(existingConversations, myId, rec.id);
                    if (!conv) {
                        const opened = await createOrOpenDirectConversation(myId, rec.id);
                        if (!opened.success || !opened.data?._id) {
                            skipped++;
                            setSendProgress({ done: i + 1, total: eligible.length });
                            continue;
                        }
                        conv = opened.data;
                        // Throttle newly created conversations cleanly inside rate limit window
                        if (i < eligible.length - 1) {
                            await new Promise((r) => setTimeout(r, 120));
                        }
                    }

                    const convId = String(conv._id);
                    const convParticipants = Array.isArray(conv.participants) && conv.participants.length > 0
                        ? conv.participants
                        : [myId, rec.id];
                    seedPublicKeyCache(convParticipants);

                    const convKey = await getOrCreateConversationKey(
                        convId,
                        myId,
                        convParticipants,
                        Array.isArray(conv.encryptedKeys) ? conv.encryptedKeys : undefined,
                        conv.e2eeKeyVersion || 1
                    );
                    if (!convKey) {
                        skipped++;
                        setSendProgress({ done: i + 1, total: eligible.length });
                        continue;
                    }

                    const msgType = uploadedPhotoData ? "image" : pickedGifUrl ? "gif" : "text";
                    const innerPayload: Record<string, any> = {
                        content: cleanText,
                    };

                    if (uploadedPhotoData) {
                        innerPayload.attachement = uploadedPhotoData.url;
                        innerPayload.attachmentMeta = {
                            fileKey: uploadedPhotoData.fileKey,
                            fileNonce: uploadedPhotoData.fileNonce,
                            size: uploadedPhotoData.size,
                            mimeType: "image/jpeg",
                            isBroadcast: true,
                        };
                    } else if (pickedGifUrl) {
                        innerPayload.attachement = pickedGifUrl;
                        innerPayload.attachmentMeta = {
                            isGif: true,
                            isBroadcast: true,
                        };
                    }

                    const e2ee = encryptMessagePayload(
                        innerPayload,
                        convKey,
                        conv.e2eeKeyVersion || 1
                    );

                    const clientId = `bcast_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 6)}`;
                    const acked = await new Promise<boolean>((resolve) => {
                        const timer = setTimeout(() => {
                            onMessageAck(onAck, true);
                            resolve(false);
                        }, 6000);
                        const onAck = (res: any) => {
                            if (res?.clientId !== clientId && res?.data?.clientId !== clientId) return;
                            clearTimeout(timer);
                            onMessageAck(onAck, true);
                            resolve(Boolean(res?.success));
                        };
                        onMessageAck(onAck);
                        newMessage({
                            conversationId: convId,
                            senderId: myId,
                            content: "",
                            attachement: null,
                            attachmentMeta: null,
                            type: msgType,
                            isEncrypted: true,
                            e2ee,
                            clientId,
                        });
                    });

                    if (acked) {
                        delivered++;
                        totalBytesLogged += JSON.stringify(e2ee).length;
                        if (uploadedPhotoData && i === 0) {
                            totalMediaBytesLogged += uploadedPhotoData.size || 0;
                        }
                    } else {
                        skipped++;
                    }
                } catch {
                    skipped++;
                }
                setSendProgress({ done: i + 1, total: eligible.length });
            }

            if (delivered > 0) {
                await Promise.all([
                    recordNetworkUsage({
                        messagesSent: delivered,
                        messageBytes: totalBytesLogged,
                        mediaBytes: totalMediaBytesLogged,
                    }),
                    markBroadcastListSent(myId, activeList.id, delivered).then(setLists),
                ]);
                hapticTap("celebration");
                BubblyAlert.alert(
                    "Broadcast Delivered 🔒",
                    skipped > 0
                        ? `Sent end-to-end encrypted to ${delivered} recipient(s). ${skipped} skipped (blocked or unavailable).`
                        : `Sent end-to-end encrypted to all ${delivered} recipient(s) privately!`
                );
                onSentSuccess?.();
                setView("lists");
            } else {
                hapticTap("error");
                BubblyAlert.alert("Broadcast Failed", "Could not deliver broadcast to any recipient right now.");
            }
        } finally {
            setIsSending(false);
            setSendProgress(null);
        }
    };

    const handleClose = () => {
        if (isSending) return;
        hapticTap("light");
        onClose();
    };

    return (
        <Modal
            visible={visible}
            animationType="slide"
            transparent
            onRequestClose={handleClose}
        >
            <KeyboardAvoidingView
                style={styles.backdrop}
                behavior={Platform.OS === "ios" ? "padding" : undefined}
            >
                <View style={styles.sheet}>
                    {/* ── Header ── */}
                    <View style={styles.header}>
                        {view !== "lists" ? (
                            <TouchableOpacity
                                onPress={() => {
                                    if (isSending) return;
                                    hapticTap("light");
                                    setView("lists");
                                }}
                                style={styles.headerIconBtn}
                            >
                                <Icons.ArrowLeft size={20} color={colors.neutral800} weight="bold" />
                            </TouchableOpacity>
                        ) : (
                            <View style={styles.headerBadgeIcon}>
                                <Icons.Megaphone size={18} color={colors.primaryDark} weight="fill" />
                            </View>
                        )}

                        <View style={{ flex: 1, minWidth: 0 }}>
                            <Typo size={16} fontWeight="800" color={colors.neutral900} textProps={{ numberOfLines: 1 }}>
                                {view === "lists"
                                    ? "E2EE Broadcast Lists"
                                    : view === "edit"
                                    ? editingListId
                                        ? "Edit Broadcast List"
                                        : "New Broadcast List"
                                    : activeList?.name || "Compose Broadcast"}
                            </Typo>
                            <Typo size={11} color={colors.neutral500} textProps={{ numberOfLines: 1 }}>
                                {view === "lists"
                                    ? "Send private 1-to-1 encrypted updates"
                                    : view === "edit"
                                    ? `${selectedRecipients.length}/${MAX_BROADCAST_RECIPIENTS} selected (min ${MIN_BROADCAST_RECIPIENTS})`
                                    : `${activeList?.recipients.length || 0} recipients · individual E2EE`}
                            </Typo>
                        </View>

                        <TouchableOpacity onPress={handleClose} style={styles.headerIconBtn}>
                            <Icons.X size={20} color={colors.neutral600} weight="bold" />
                        </TouchableOpacity>
                    </View>

                    {/* ── LISTS VIEW ── */}
                    {view === "lists" && (
                        <View style={styles.body}>
                            <View style={styles.infoBanner}>
                                <Icons.ShieldCheck size={16} color={colors.primaryDark} weight="fill" />
                                <Typo size={11.5} color={colors.neutral700} style={{ flex: 1, lineHeight: 16 }}>
                                    Broadcasts send as separate end-to-end encrypted DMs. Recipients never see who else received it.
                                </Typo>
                            </View>

                            {loadingData ? (
                                <View style={styles.centerBox}>
                                    <ActivityIndicator size="small" color={colors.primaryDark} />
                                </View>
                            ) : lists.length === 0 ? (
                                <View style={styles.centerBox}>
                                    <View style={styles.emptyIconCircle}>
                                        <Icons.MegaphoneSimple size={30} color={colors.primaryDark} weight="duotone" />
                                    </View>
                                    <Typo size={15} fontWeight="800" color={colors.neutral800}>
                                        No Broadcast Lists Yet
                                    </Typo>
                                    <Typo size={12.5} color={colors.neutral500} style={{ textAlign: "center", paddingHorizontal: scale(16) }}>
                                        Create a list of 2 to 50 contacts to share announcements or photos privately at once.
                                    </Typo>
                                </View>
                            ) : (
                                <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: verticalScale(16), gap: verticalScale(10) }}>
                                    {lists.map((item) => (
                                        <TouchableOpacity
                                            key={item.id}
                                            style={styles.listCard}
                                            activeOpacity={0.82}
                                            onPress={() => openComposer(item)}
                                        >
                                            <View style={styles.listCardIcon}>
                                                <Icons.Megaphone size={20} color={colors.primaryDark} weight="fill" />
                                            </View>
                                            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                                                <Typo size={14.5} fontWeight="800" color={colors.neutral900} textProps={{ numberOfLines: 1 }}>
                                                    {item.name}
                                                </Typo>
                                                <Typo size={11.5} color={colors.neutral500} textProps={{ numberOfLines: 1 }}>
                                                    {item.recipients.length} recipients
                                                    {item.sentCount > 0 ? ` · ${item.sentCount} DMs sent` : ""}
                                                </Typo>
                                            </View>
                                            <TouchableOpacity
                                                onPress={() => startEditList(item)}
                                                style={styles.smallActionBtn}
                                            >
                                                <Icons.PencilSimple size={16} color={colors.neutral700} weight="bold" />
                                            </TouchableOpacity>
                                            <TouchableOpacity
                                                onPress={() => handleDeleteList(item)}
                                                style={styles.smallActionBtn}
                                            >
                                                <Icons.Trash size={16} color={colors.rose} weight="bold" />
                                            </TouchableOpacity>
                                        </TouchableOpacity>
                                    ))}
                                </ScrollView>
                            )}

                            <TouchableOpacity style={styles.primaryBtn} onPress={startCreateNew} activeOpacity={0.85}>
                                <Icons.Plus size={17} color={colors.black} weight="bold" />
                                <Typo size={14} fontWeight="800" color={colors.black}>
                                    New Broadcast List
                                </Typo>
                            </TouchableOpacity>
                        </View>
                    )}

                    {/* ── CREATE / EDIT VIEW ── */}
                    {view === "edit" && (
                        <View style={styles.body}>
                            <TextInput
                                style={styles.nameInput}
                                placeholder="List Name (e.g. Close Friends, Team Updates)"
                                placeholderTextColor={colors.neutral400}
                                value={listName}
                                onChangeText={setListName}
                                maxLength={48}
                            />

                            <View style={styles.searchBar}>
                                <Icons.MagnifyingGlass size={16} color={colors.neutral400} weight="bold" />
                                <TextInput
                                    style={styles.searchInput}
                                    placeholder="Search contacts..."
                                    placeholderTextColor={colors.neutral400}
                                    value={contactSearch}
                                    onChangeText={setContactSearch}
                                />
                            </View>

                            <ScrollView showsVerticalScrollIndicator={false} style={{ flex: 1 }}>
                                {availableContacts.length === 0 ? (
                                    <View style={styles.centerBox}>
                                        <Typo size={13} color={colors.neutral400}>
                                            No eligible contacts found.
                                        </Typo>
                                    </View>
                                ) : (
                                    availableContacts.map((c) => {
                                        const cid = String(c._id || c.id);
                                        const isSelected = !!selectedMap[cid];
                                        return (
                                            <TouchableOpacity
                                                key={cid}
                                                style={[styles.contactRow, isSelected && styles.contactRowSelected]}
                                                onPress={() => toggleRecipient(c)}
                                                activeOpacity={0.75}
                                            >
                                                <Avatar size={40} uri={c.avatar || null} />
                                                <View style={{ flex: 1, minWidth: 0 }}>
                                                    <Typo size={14} fontWeight="700" color={colors.neutral900} textProps={{ numberOfLines: 1 }}>
                                                        {c.name}
                                                    </Typo>
                                                    {Boolean(c.email) && (
                                                        <Typo size={11.5} color={colors.neutral400} textProps={{ numberOfLines: 1 }}>
                                                            {c.email}
                                                        </Typo>
                                                    )}
                                                </View>
                                                <View style={[styles.checkCircle, isSelected && styles.checkCircleActive]}>
                                                    {isSelected && <Icons.Check size={12} color={colors.black} weight="bold" />}
                                                </View>
                                            </TouchableOpacity>
                                        );
                                    })
                                )}
                            </ScrollView>

                            <TouchableOpacity
                                style={[
                                    styles.primaryBtn,
                                    (!listName.trim() || selectedRecipients.length < MIN_BROADCAST_RECIPIENTS) && { opacity: 0.5 },
                                ]}
                                onPress={handleSaveList}
                                disabled={savingList}
                                activeOpacity={0.85}
                            >
                                {savingList ? (
                                    <ActivityIndicator size="small" color={colors.black} />
                                ) : (
                                    <Typo size={14} fontWeight="800" color={colors.black}>
                                        Save Broadcast List ({selectedRecipients.length})
                                    </Typo>
                                )}
                            </TouchableOpacity>
                        </View>
                    )}

                    {/* ── COMPOSE BROADCAST VIEW ── */}
                    {view === "compose" && activeList && (
                        <View style={styles.body}>
                            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ maxHeight: verticalScale(40) }} contentContainerStyle={{ gap: scale(6), alignItems: "center" }}>
                                {activeList.recipients.map((r) => (
                                    <View key={r.id} style={styles.recipientChip}>
                                        <Avatar size={20} uri={r.avatar || null} />
                                        <Typo size={11.5} fontWeight="700" color={colors.neutral800}>
                                            {r.name.split(" ")[0]}
                                        </Typo>
                                    </View>
                                ))}
                            </ScrollView>

                            {(pickedPhotoUri || pickedGifUrl) && (
                                <View style={styles.mediaPreviewWrap}>
                                    <Image
                                        source={{ uri: pickedPhotoUri || pickedGifUrl || "" }}
                                        style={styles.mediaPreview}
                                        contentFit="cover"
                                    />
                                    <TouchableOpacity
                                        style={styles.mediaRemoveBtn}
                                        onPress={() => {
                                            setPickedPhotoUri(null);
                                            setPickedGifUrl(null);
                                        }}
                                    >
                                        <Icons.X size={14} color={colors.white} weight="bold" />
                                    </TouchableOpacity>
                                </View>
                            )}

                            <TextInput
                                style={styles.composeInput}
                                placeholder="Write an E2EE broadcast message..."
                                placeholderTextColor={colors.neutral400}
                                value={messageText}
                                onChangeText={setMessageText}
                                multiline
                                maxLength={2000}
                            />

                            <View style={styles.mediaActionRow}>
                                <TouchableOpacity style={styles.mediaBtn} onPress={pickPhotoForBroadcast} disabled={isSending}>
                                    <Icons.Image size={18} color={colors.primaryDark} weight="bold" />
                                    <Typo size={12.5} fontWeight="700" color={colors.neutral800}>Photo</Typo>
                                </TouchableOpacity>

                                <TouchableOpacity style={styles.mediaBtn} onPress={() => setShowGifModal(true)} disabled={isSending}>
                                    <Icons.Gif size={18} color={colors.primaryDark} weight="bold" />
                                    <Typo size={12.5} fontWeight="700" color={colors.neutral800}>GIF</Typo>
                                </TouchableOpacity>
                            </View>

                            {sendProgress && (
                                <View style={styles.progressRow}>
                                    <ActivityIndicator size="small" color={colors.primaryDark} />
                                    <Typo size={12} fontWeight="700" color={colors.neutral700}>
                                        Encrypting & sending {sendProgress.done} / {sendProgress.total}...
                                    </Typo>
                                </View>
                            )}

                            <TouchableOpacity
                                style={[
                                    styles.primaryBtn,
                                    (isSending || (!messageText.trim() && !pickedPhotoUri && !pickedGifUrl)) && { opacity: 0.6 },
                                ]}
                                onPress={handleSendBroadcast}
                                disabled={isSending}
                                activeOpacity={0.85}
                            >
                                {isSending ? (
                                    <ActivityIndicator size="small" color={colors.black} />
                                ) : (
                                    <>
                                        <Icons.PaperPlaneRight size={17} color={colors.black} weight="fill" />
                                        <Typo size={14} fontWeight="800" color={colors.black}>
                                            Send E2EE Broadcast
                                        </Typo>
                                    </>
                                )}
                            </TouchableOpacity>
                        </View>
                    )}
                </View>
            </KeyboardAvoidingView>

            <GifPickerModal
                visible={showGifModal}
                disableStickers={true}
                onClose={() => setShowGifModal(false)}
                onSelectGif={(selection: GifSelection) => {
                    if (selection.url) {
                        setPickedGifUrl(selection.url);
                        setPickedPhotoUri(null);
                    } else if (selection.localUri) {
                        setPickedPhotoUri(selection.localUri);
                        setPickedGifUrl(null);
                    }
                    setShowGifModal(false);
                }}
            />
        </Modal>
    );
};

const styles = StyleSheet.create({
    backdrop: {
        flex: 1,
        backgroundColor: "rgba(0,0,0,0.55)",
        justifyContent: "flex-end",
    },
    sheet: {
        backgroundColor: colors.white,
        borderTopLeftRadius: radius._24,
        borderTopRightRadius: radius._24,
        height: "84%",
        paddingHorizontal: spacingX._20,
        paddingTop: spacingY._15,
        paddingBottom: spacingY._20,
    },
    header: {
        flexDirection: "row",
        alignItems: "center",
        gap: scale(10),
        paddingBottom: spacingY._12,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: colors.neutral200,
    },
    headerIconBtn: {
        width: scale(36),
        height: scale(36),
        borderRadius: radius.full,
        backgroundColor: colors.neutral100,
        alignItems: "center",
        justifyContent: "center",
    },
    headerBadgeIcon: {
        width: scale(36),
        height: scale(36),
        borderRadius: radius.full,
        backgroundColor: colors.primaryLight,
        alignItems: "center",
        justifyContent: "center",
    },
    body: {
        flex: 1,
        paddingTop: spacingY._12,
        gap: spacingY._10,
    },
    infoBanner: {
        flexDirection: "row",
        alignItems: "center",
        gap: scale(8),
        backgroundColor: colors.primaryLight,
        borderRadius: radius._12,
        paddingHorizontal: scale(12),
        paddingVertical: verticalScale(8),
    },
    centerBox: {
        flex: 1,
        alignItems: "center",
        justifyContent: "center",
        gap: verticalScale(8),
        paddingVertical: verticalScale(24),
    },
    emptyIconCircle: {
        width: scale(64),
        height: scale(64),
        borderRadius: radius.full,
        backgroundColor: colors.primaryLight,
        alignItems: "center",
        justifyContent: "center",
    },
    listCard: {
        flexDirection: "row",
        alignItems: "center",
        gap: scale(10),
        padding: scale(12),
        borderRadius: radius._15,
        backgroundColor: colors.neutral50,
        borderWidth: 1,
        borderColor: colors.neutral200,
    },
    listCardIcon: {
        width: scale(40),
        height: scale(40),
        borderRadius: radius._12,
        backgroundColor: colors.primaryLight,
        alignItems: "center",
        justifyContent: "center",
    },
    smallActionBtn: {
        width: scale(34),
        height: scale(34),
        borderRadius: radius.full,
        backgroundColor: colors.white,
        borderWidth: 1,
        borderColor: colors.neutral200,
        alignItems: "center",
        justifyContent: "center",
    },
    nameInput: {
        borderWidth: 1.5,
        borderColor: colors.neutral200,
        borderRadius: radius._12,
        paddingHorizontal: scale(14),
        paddingVertical: verticalScale(10),
        fontSize: scale(14),
        color: colors.neutral900,
        backgroundColor: colors.neutral50,
    },
    searchBar: {
        flexDirection: "row",
        alignItems: "center",
        gap: scale(8),
        backgroundColor: colors.neutral100,
        borderRadius: radius.full,
        paddingHorizontal: scale(14),
        paddingVertical: verticalScale(8),
    },
    searchInput: {
        flex: 1,
        fontSize: scale(13.5),
        color: colors.neutral900,
        padding: 0,
    },
    contactRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: scale(10),
        paddingVertical: verticalScale(8),
        paddingHorizontal: scale(8),
        borderRadius: radius._12,
    },
    contactRowSelected: {
        backgroundColor: colors.primaryLight,
    },
    checkCircle: {
        width: scale(22),
        height: scale(22),
        borderRadius: radius.full,
        borderWidth: 1.5,
        borderColor: colors.neutral300,
        alignItems: "center",
        justifyContent: "center",
    },
    checkCircleActive: {
        backgroundColor: colors.primary,
        borderColor: colors.primary,
    },
    recipientChip: {
        flexDirection: "row",
        alignItems: "center",
        gap: scale(5),
        backgroundColor: colors.neutral100,
        borderRadius: radius.full,
        paddingHorizontal: scale(8),
        paddingVertical: verticalScale(4),
    },
    mediaPreviewWrap: {
        position: "relative",
        alignSelf: "flex-start",
        borderRadius: radius._15,
        overflow: "hidden",
    },
    mediaPreview: {
        width: scale(120),
        height: scale(120),
        borderRadius: radius._15,
    },
    mediaRemoveBtn: {
        position: "absolute",
        top: 6,
        right: 6,
        width: 24,
        height: 24,
        borderRadius: 12,
        backgroundColor: "rgba(0,0,0,0.65)",
        alignItems: "center",
        justifyContent: "center",
    },
    composeInput: {
        flex: 1,
        minHeight: verticalScale(100),
        borderWidth: 1.5,
        borderColor: colors.neutral200,
        borderRadius: radius._15,
        padding: scale(12),
        fontSize: scale(14.5),
        color: colors.neutral900,
        textAlignVertical: "top",
        backgroundColor: colors.neutral50,
    },
    mediaActionRow: {
        flexDirection: "row",
        gap: scale(10),
    },
    mediaBtn: {
        flexDirection: "row",
        alignItems: "center",
        gap: scale(6),
        paddingHorizontal: scale(14),
        paddingVertical: verticalScale(8),
        borderRadius: radius.full,
        backgroundColor: colors.neutral100,
        borderWidth: 1,
        borderColor: colors.neutral200,
    },
    progressRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: scale(8),
        justifyContent: "center",
    },
    primaryBtn: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: scale(8),
        backgroundColor: colors.primary,
        borderRadius: radius.full,
        paddingVertical: verticalScale(13),
    },
});
