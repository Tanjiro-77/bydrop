/**
 * frontend/app/(main)/starredMessages.tsx
 *
 * Centralized Starred Messages Screen (V3.1.2 Flagship).
 * Allows users to view, search, unstar, and jump directly to any saved message across all chats.
 */

import React, { useEffect, useState, useMemo, useCallback } from "react";
import {
    View,
    FlatList,
    StyleSheet,
    TouchableOpacity,
    TextInput,
    ActivityIndicator,
    Platform,
    Modal,
    KeyboardAvoidingView,
} from "react-native";
import { BubblyAlert } from "../../components/BubblyAlert";
import { useRouter } from "expo-router";
import * as Icons from "phosphor-react-native";
import { Image } from "expo-image";
import ScreenWrapper from "../../components/ScreenWrapper";
import Typo from "../../components/Typo";
import BackButton from "../../components/BackButton";
import Avatar from "../../components/Avatar";
import { colors, radius, spacingX, spacingY } from "../../constants/theme";
import { scale, verticalScale } from "../../utils/styling";
import {
    getSavedMessages,
    getStarredMessages,
    saveMessage,
    toggleStarMessage,
    isSocketConnected,
    onSocketConnectionChange,
} from "../../socket/socketEvents";
import { formatRichPreviewText } from "../../utils/featureStorage";
import { hapticTap } from "../../utils/haptics";
import { useAuth } from "../../contexts/authContext";
import { decryptMessagePayload, getOrCreateConversationKey } from "../../utils/e2ee";
import { downloadAndDecryptE2EEFile } from "../../services/imageService";
import moment from "moment";

interface StarredItem {
    _id?: string;
    savedId?: string;
    note?: string;
    conversationId: string;
    savedAt?: string;
    createdAt?: string;
    message?: {
        id?: string;
        _id?: string;
        content?: string;
        type?: string;
        attachement?: string;
        attachmentMeta?: {
            name?: string;
            size?: number;
            mimeType?: string;
            url?: string;
        };
        voiceUrl?: string;
        voiceDuration?: number;
        createdAt?: string;
        sender?: {
            id?: string;
            _id?: string;
            name: string;
            avatar?: string;
        };
        senderId?: {
            id?: string;
            _id?: string;
            name: string;
            avatar?: string;
        };
    };
    messageId?: {
        id?: string;
        _id?: string;
        content?: string;
        type?: string;
        attachement?: string;
        attachmentMeta?: {
            name?: string;
            size?: number;
            mimeType?: string;
            url?: string;
        };
        voiceUrl?: string;
        voiceDuration?: number;
        createdAt?: string;
        sender?: {
            id?: string;
            _id?: string;
            name: string;
            avatar?: string;
        };
        senderId?: {
            id?: string;
            _id?: string;
            name: string;
            avatar?: string;
        };
    };
}

const StarredMessagesScreen = () => {
    const router = useRouter();
    const { user: currentUser } = useAuth();
    const [starredList, setStarredList] = useState<StarredItem[]>([]);
    const [loading, setLoading] = useState(true);
    const [searchQuery, setSearchQuery] = useState("");
    const [isSearching, setIsSearching] = useState(false);
    const [editingNoteItem, setEditingNoteItem] = useState<StarredItem | null>(null);
    const [noteDraft, setNoteDraft] = useState("");
    const [savingNote, setSavingNote] = useState(false);

    useEffect(() => {
        let fetched = false;
        const timer = setTimeout(() => setLoading(false), 6000);
        const handler = async (res: any) => {
            fetched = true;
            clearTimeout(timer);
            setLoading(false);
            if (res?.success && Array.isArray(res.data)) {
                const rawItems: StarredItem[] = res.data;
                if (!currentUser?.id) {
                    setStarredList(rawItems);
                    return;
                }
                const resolved = await Promise.all(
                    rawItems.map(async (item: any) => {
                        const msg = item.message || item.messageId;
                        if (!msg?.isEncrypted || !msg?.e2ee) return item;
                        try {
                            const convKey = await getOrCreateConversationKey(
                                item.conversationId,
                                currentUser.id!,
                                item.conversation?.participants || []
                            );
                            if (!convKey) return item;
                            const plain = decryptMessagePayload(msg.e2ee, convKey);
                            if (!plain) return item;
                            let resolvedAttachment = plain.attachement ?? msg.attachement;
                            let resolvedMeta = plain.attachmentMeta ?? msg.attachmentMeta;
                            if (resolvedMeta?.url && resolvedMeta?.fileKey && resolvedMeta?.fileNonce) {
                                const localUri = await downloadAndDecryptE2EEFile(
                                    resolvedMeta.url,
                                    resolvedMeta.fileKey,
                                    resolvedMeta.fileNonce,
                                    resolvedMeta.mimeType || "application/octet-stream"
                                ).catch(() => null);
                                if (localUri) {
                                    resolvedAttachment = localUri;
                                    resolvedMeta = { ...resolvedMeta, url: localUri };
                                }
                            }
                            const decryptedMsg = {
                                ...msg,
                                content: plain.content ?? msg.content,
                                type: plain.type ?? msg.type,
                                attachement: resolvedAttachment,
                                attachmentMeta: resolvedMeta,
                                voiceUrl: plain.voiceUrl ?? msg.voiceUrl,
                                voiceDuration: plain.voiceDuration ?? msg.voiceDuration,
                            };
                            return item.message ? { ...item, message: decryptedMsg } : { ...item, messageId: decryptedMsg };
                        } catch {
                            return item;
                        }
                    })
                );
                const withNotes = resolved.map((it: any) => {
                    const m = it.message || it.messageId;
                    const mid = String(m?.id || m?._id || "");
                    if (mid && notesMap.has(mid) && !it.note) {
                        return { ...it, note: notesMap.get(mid) };
                    }
                    return it;
                });
                setStarredList(withNotes);
            }
        };

        const notesMap = new Map<string, string>();
        const savedNotesHandler = (res: any) => {
            if (!res?.success || !Array.isArray(res.data)) return;
            for (const entry of res.data) {
                const mid = String(entry?.messageId?._id || entry?.messageId?.id || entry?.messageId || "");
                if (mid && typeof entry.note === "string") {
                    notesMap.set(mid, entry.note);
                }
            }
            setStarredList((prev) =>
                prev.map((it) => {
                    const m = it.message || it.messageId;
                    const mid = String(m?.id || m?._id || "");
                    if (mid && notesMap.has(mid) && !it.note) {
                        return { ...it, note: notesMap.get(mid) };
                    }
                    return it;
                })
            );
        };

        getStarredMessages(handler);
        getSavedMessages(savedNotesHandler);
        const unsubConn = onSocketConnectionChange((connected) => {
            if (connected && !fetched) {
                getStarredMessages({ page: 1, limit: 50 });
                getSavedMessages({});
            }
        });
        if (isSocketConnected()) {
            getStarredMessages({ page: 1, limit: 50 });
            getSavedMessages({});
        }

        return () => {
            clearTimeout(timer);
            unsubConn();
            getStarredMessages(handler, true);
            getSavedMessages(savedNotesHandler, true);
        };
    }, [currentUser?.id]);

    const handleUnstar = useCallback((item: StarredItem) => {
        const msg = item.message || item.messageId;
        const msgId = msg?.id || msg?._id || item._id || item.savedId;
        if (!msgId) return;
        hapticTap("warning");

        BubblyAlert.alert(
            "Remove Star",
            "Are you sure you want to remove this message from your starred messages?",
            [
                { text: "Cancel", style: "cancel" },
                {
                    text: "Remove",
                    style: "destructive",
                    onPress: () => {
                        hapticTap("heavy");
                        toggleStarMessage({
                            messageId: msgId,
                            conversationId: item.conversationId,
                        });
                        const idToRemove = item.savedId || item._id;
                        setStarredList(prev => prev.filter(s => (s.savedId || s._id) !== idToRemove));
                    },
                },
            ]
        );
    }, [currentUser?.id]);

    const handleJumpToChat = useCallback((item: StarredItem) => {
        if (!item.conversationId) return;
        hapticTap("medium");
        const msg = item.message || item.messageId;
        const sender = msg?.sender || msg?.senderId;
        const conv = (item as any).conversation;
        const convType = conv?.type || "direct";
        const convName = conv?.name || sender?.name || "Chat";
        const convAvatar = conv?.avatar || sender?.avatar || "";
        const participants = Array.isArray(conv?.participants) ? JSON.stringify(conv.participants) : "[]";
        const msgId = msg?.id || msg?._id || "";
        router.push({
            pathname: "/(main)/conversation",
            params: {
                id: item.conversationId,
                name: convName,
                avatar: convAvatar,
                type: convType,
                participants,
                highlightMessageId: msgId,
            },
        });
    }, [router]);

    const handleOpenNoteEditor = useCallback((item: StarredItem) => {
        hapticTap("light");
        setEditingNoteItem(item);
        setNoteDraft(item.note || "");
    }, []);

    const handleSaveNote = useCallback(() => {
        if (!editingNoteItem || savingNote) return;
        const msg = editingNoteItem.message || editingNoteItem.messageId;
        const msgId = msg?.id || msg?._id;
        if (!msgId) return;

        if (!isSocketConnected()) {
            hapticTap("error");
            BubblyAlert.alert("Offline", "Reconnect to save your personal note.");
            return;
        }

        const cleaned = noteDraft.trim().slice(0, 200);
        setSavingNote(true);
        let settled = false;
        const ackTimer = setTimeout(() => {
            if (settled) return;
            settled = true;
            saveMessage(onSavedAck, true);
            setSavingNote(false);
        }, 6000);

        const onSavedAck = (res: any) => {
            if (settled) return;
            settled = true;
            clearTimeout(ackTimer);
            saveMessage(onSavedAck, true);
            setSavingNote(false);
            if (res?.success) {
                const savedNote = typeof res.data?.note === "string" ? res.data.note : cleaned;
                setStarredList((prev) =>
                    prev.map((it) => {
                        const m = it.message || it.messageId;
                        const id = m?.id || m?._id;
                        return id === msgId ? { ...it, note: savedNote } : it;
                    })
                );
                hapticTap("success");
                setEditingNoteItem(null);
            } else {
                hapticTap("error");
                BubblyAlert.alert("Note Error", res?.msg || "Could not save personal note.");
            }
        };

        saveMessage(onSavedAck);
        saveMessage({ messageId: String(msgId), save: true, note: cleaned });
    }, [editingNoteItem, noteDraft, savingNote]);

    const filteredList = useMemo(() => {
        if (!searchQuery.trim()) return starredList;
        const q = searchQuery.toLowerCase().trim();
        return starredList.filter(item => {
            const msg = item.message || item.messageId;
            const sender = msg?.sender || msg?.senderId;
            const contentMatch = msg?.content?.toLowerCase().includes(q);
            const senderMatch = sender?.name?.toLowerCase().includes(q);
            const fileNameMatch = msg?.attachmentMeta?.name?.toLowerCase().includes(q);
            const noteMatch = item.note?.toLowerCase().includes(q);
            return contentMatch || senderMatch || fileNameMatch || noteMatch;
        });
    }, [starredList, searchQuery]);

    const renderItem = useCallback(({ item }: { item: StarredItem }) => {
        const msg = item.message || item.messageId;
        if (!msg) return null;

        const sender = msg.sender || msg.senderId;
        const timeAgo = moment(msg.createdAt || item.savedAt || item.createdAt).fromNow();
        const isVoice = !!msg.voiceUrl;
        const isImage = msg.type === "image" || (msg.attachement && msg.attachmentMeta?.mimeType?.startsWith("image/"));
        const isFile = msg.type === "file" || (msg.attachement && !isImage);

        return (
            <TouchableOpacity
                style={styles.card}
                activeOpacity={0.7}
                onPress={() => handleJumpToChat(item)}
            >
                <View style={styles.cardHeader}>
                    <View style={styles.senderRow}>
                        <Avatar
                            uri={sender?.avatar}
                            size={verticalScale(32)}
                        />
                        <View style={{ marginLeft: spacingX._7, flex: 1, minWidth: 0 }}>
                            <Typo size={13} fontWeight="600" color={colors.neutral800} textProps={{ numberOfLines: 1 }}>
                                {sender?.name || "Unknown"}
                            </Typo>
                            <Typo size={11} color={colors.neutral400}>
                                {timeAgo}
                            </Typo>
                        </View>
                    </View>
                    <View style={styles.headerActions}>
                        <TouchableOpacity
                            onPress={() => handleUnstar(item)}
                            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                            style={styles.starBtn}
                        >
                            <Icons.Star size={verticalScale(16)} color={'#f59e0b'} weight="fill" />
                        </TouchableOpacity>
                    </View>
                </View>

                {/* Content body */}
                {isImage && (
                    <View style={styles.attachmentPreview}>
                        <Image
                            source={{ uri: msg.attachmentMeta?.url || msg.attachement }}
                            style={styles.thumbImage}
                            contentFit="cover"
                        />
                    </View>
                )}

                {isFile && (
                    <View style={styles.fileRow}>
                        <View style={styles.fileIconWrap}>
                            <Icons.FileText size={verticalScale(18)} color={colors.primaryDark} weight="fill" />
                        </View>
                        <Typo size={12} fontWeight="500" color={colors.neutral700} textProps={{ numberOfLines: 1 }} style={{ flex: 1 }}>
                            {msg.attachmentMeta?.name || "Shared Document"}
                        </Typo>
                    </View>
                )}

                {isVoice && (
                    <View style={styles.voiceRow}>
                        <Icons.Microphone size={verticalScale(16)} color={colors.primary} weight="fill" />
                        <Typo size={12} fontWeight="500" color={colors.neutral600}>
                            Voice Note ({msg.voiceDuration ? `${Math.round(msg.voiceDuration)}s` : "Audio"})
                        </Typo>
                    </View>
                )}

                {!!msg.content && (
                    <Typo size={13.5} color={colors.neutral700} style={styles.messageText} textProps={{ numberOfLines: 3 }}>
                        {formatRichPreviewText(msg.content)}
                    </Typo>
                )}

                {!!item.note && (
                    <View style={styles.noteBadge}>
                        <Icons.NotePencil size={13} color={colors.primaryDark} weight="fill" />
                        <Typo size={12} fontWeight="600" color={colors.neutral800} style={{ flex: 1 }}>
                            {item.note}
                        </Typo>
                    </View>
                )}

                <View style={styles.jumpRow}>
                    <TouchableOpacity
                        style={styles.noteEditPill}
                        onPress={(e) => {
                            e?.stopPropagation?.();
                            handleOpenNoteEditor(item);
                        }}
                        activeOpacity={0.75}
                    >
                        <Icons.PencilSimple size={12} color={colors.primaryDark} weight="bold" />
                        <Typo size={11} fontWeight="700" color={colors.primaryDark}>
                            {item.note ? "Edit Note" : "Add / Edit Note"}
                        </Typo>
                    </TouchableOpacity>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: scale(3) }}>
                        <Typo size={11.5} fontWeight="600" color={colors.primaryDark}>
                            Jump to conversation
                        </Typo>
                        <Icons.CaretRight size={verticalScale(12)} color={colors.primaryDark} weight="bold" />
                    </View>
                </View>
            </TouchableOpacity>
        );
    }, [handleJumpToChat, handleUnstar, handleOpenNoteEditor]);

    return (
        <ScreenWrapper backgroundColor={colors.white} style={{ backgroundColor: colors.white }}>
            <View style={{ flex: 1, backgroundColor: colors.white }}>
            {/* Header */}
            <View style={styles.header}>
                <BackButton color={colors.neutral900} />
                {isSearching ? (
                    <View style={styles.searchBox}>
                        <Icons.MagnifyingGlass size={verticalScale(16)} color={colors.neutral400} />
                        <TextInput
                            style={styles.searchInput}
                            placeholder="Search starred messages..."
                            placeholderTextColor={colors.neutral400}
                            value={searchQuery}
                            onChangeText={setSearchQuery}
                            autoFocus
                        />
                        <TouchableOpacity onPress={() => { hapticTap("light"); setSearchQuery(""); setIsSearching(false); }}>
                            <Icons.X size={verticalScale(16)} color={colors.neutral500} />
                        </TouchableOpacity>
                    </View>
                ) : (
                    <>
                        <View style={styles.headerTitleWrap}>
                            <Typo size={18} fontWeight="700" color={colors.neutral900}>
                                Starred Messages
                            </Typo>
                            <Typo size={11} color={colors.neutral400}>
                                {starredList.length} saved
                            </Typo>
                        </View>
                        <TouchableOpacity
                            style={styles.iconBtn}
                            onPress={() => { hapticTap("medium"); setIsSearching(true); }}
                            activeOpacity={0.7}
                        >
                            <Icons.MagnifyingGlass size={verticalScale(20)} color={colors.neutral700} />
                        </TouchableOpacity>
                    </>
                )}
            </View>

            {loading ? (
                <View style={styles.centerContainer}>
                    <ActivityIndicator size="large" color={colors.primary} />
                    <Typo size={13} color={colors.neutral400} style={{ marginTop: spacingY._10 }}>
                        Loading starred messages...
                    </Typo>
                </View>
            ) : filteredList.length === 0 ? (
                <View style={styles.centerContainer}>
                    <View style={styles.emptyIconCircle}>
                        <Icons.Star size={verticalScale(40)} color={'#f59e0b'} weight="duotone" />
                    </View>
                    <Typo size={16} fontWeight="700" color={colors.neutral800} style={{ marginTop: spacingY._15 }}>
                        {searchQuery ? "No matching messages" : "No Starred Messages"}
                    </Typo>
                    <Typo size={12.5} color={colors.neutral400} style={styles.emptySubtitle}>
                        {searchQuery
                            ? "Try searching with different keywords."
                            : "Star important messages in any conversation to easily find them here anytime."}
                    </Typo>
                </View>
            ) : (
                <FlatList
                    data={filteredList}
                    keyExtractor={(item, idx) => item.savedId || item._id || item.message?.id || item.messageId?.id || `star-${idx}`}
                    renderItem={renderItem}
                    contentContainerStyle={styles.listContent}
                    showsVerticalScrollIndicator={false}
                />
            )}
            </View>

            {/* ── Personal Note Modal ── */}
            <Modal
                visible={!!editingNoteItem}
                transparent
                animationType="fade"
                onRequestClose={() => !savingNote && setEditingNoteItem(null)}
            >
                <KeyboardAvoidingView
                    style={styles.noteBackdrop}
                    behavior={Platform.OS === "ios" ? "padding" : undefined}
                >
                    <View style={styles.noteCard}>
                        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                            <Typo size={16} fontWeight="800" color={colors.neutral900}>
                                Personal Note
                            </Typo>
                            <TouchableOpacity onPress={() => !savingNote && setEditingNoteItem(null)}>
                                <Icons.X size={18} color={colors.neutral600} weight="bold" />
                            </TouchableOpacity>
                        </View>
                        <Typo size={11.5} color={colors.neutral500}>
                            Private reminder attached to this saved message (only visible to you, max 200 chars).
                        </Typo>
                        <TextInput
                            style={styles.noteInput}
                            placeholder="Add a reminder or context..."
                            placeholderTextColor={colors.neutral400}
                            value={noteDraft}
                            onChangeText={setNoteDraft}
                            multiline
                            maxLength={200}
                            autoFocus
                        />
                        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                            <Typo size={11} color={colors.neutral400}>
                                {noteDraft.length}/200
                            </Typo>
                            <View style={{ flexDirection: "row", gap: scale(8) }}>
                                {editingNoteItem?.note ? (
                                    <TouchableOpacity
                                        style={styles.noteCancelBtn}
                                        onPress={() => setNoteDraft("")}
                                        disabled={savingNote}
                                    >
                                        <Typo size={12.5} fontWeight="700" color={colors.rose}>Clear</Typo>
                                    </TouchableOpacity>
                                ) : null}
                                <TouchableOpacity
                                    style={styles.noteSaveBtn}
                                    onPress={handleSaveNote}
                                    disabled={savingNote}
                                >
                                    {savingNote ? (
                                        <ActivityIndicator size="small" color={colors.black} />
                                    ) : (
                                        <Typo size={12.5} fontWeight="800" color={colors.black}>Save Note</Typo>
                                    )}
                                </TouchableOpacity>
                            </View>
                        </View>
                    </View>
                </KeyboardAvoidingView>
            </Modal>
        </ScreenWrapper>
    );
};

export default StarredMessagesScreen;

const styles = StyleSheet.create({
    header: {
        flexDirection: "row",
        alignItems: "center",
        paddingHorizontal: spacingX._15,
        paddingVertical: spacingY._10,
        borderBottomWidth: 1,
        borderBottomColor: colors.neutral100,
        gap: spacingX._10,
    },
    headerTitleWrap: {
        flex: 1,
        minWidth: 0,
        marginLeft: spacingX._5,
    },
    searchBox: {
        flex: 1,
        flexDirection: "row",
        alignItems: "center",
        backgroundColor: colors.neutral100,
        borderRadius: radius._12,
        paddingHorizontal: spacingX._10,
        paddingVertical: Platform.OS === "ios" ? spacingY._7 : spacingY._5,
        gap: spacingX._7,
    },
    searchInput: {
        flex: 1,
        fontSize: scale(13.5),
        color: colors.neutral900,
        padding: 0,
    },
    iconBtn: {
        padding: spacingX._7,
        borderRadius: radius.full,
        backgroundColor: colors.neutral100,
    },
    centerContainer: {
        flex: 1,
        alignItems: "center",
        justifyContent: "center",
        paddingHorizontal: spacingX._30,
    },
    emptyIconCircle: {
        width: verticalScale(76),
        height: verticalScale(76),
        borderRadius: radius.full,
        backgroundColor: "#fef9c3",
        alignItems: "center",
        justifyContent: "center",
    },
    emptySubtitle: {
        textAlign: "center",
        marginTop: spacingY._7,
        lineHeight: 18,
    },
    listContent: {
        padding: spacingX._15,
        paddingBottom: spacingY._30,
        gap: spacingY._12,
    },
    card: {
        backgroundColor: colors.white,
        borderRadius: radius._15,
        padding: spacingX._12,
        borderWidth: 1,
        borderColor: colors.neutral200,
        shadowColor: colors.black,
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.04,
        shadowRadius: 6,
        elevation: 2,
    },
    cardHeader: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        marginBottom: spacingY._7,
    },
    senderRow: {
        flexDirection: "row",
        alignItems: "center",
        flex: 1,
    },
    headerActions: {
        flexDirection: "row",
        alignItems: "center",
    },
    starBtn: {
        padding: spacingX._5,
    },
    attachmentPreview: {
        width: "100%",
        height: verticalScale(140),
        borderRadius: radius._10,
        overflow: "hidden",
        marginVertical: spacingY._7,
        backgroundColor: colors.neutral100,
    },
    thumbImage: {
        width: "100%",
        height: "100%",
    },
    fileRow: {
        flexDirection: "row",
        alignItems: "center",
        backgroundColor: colors.neutral100,
        borderRadius: radius._10,
        padding: spacingX._7,
        gap: spacingX._7,
        marginVertical: spacingY._5,
    },
    fileIconWrap: {
        width: verticalScale(30),
        height: verticalScale(30),
        borderRadius: radius._8,
        backgroundColor: colors.primaryLight,
        alignItems: "center",
        justifyContent: "center",
    },
    voiceRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: spacingX._7,
        backgroundColor: colors.primaryLight,
        paddingHorizontal: spacingX._10,
        paddingVertical: spacingY._7,
        borderRadius: radius._10,
        marginVertical: spacingY._5,
    },
    messageText: {
        marginVertical: spacingY._5,
        lineHeight: 19,
    },
    jumpRow: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: scale(6),
        marginTop: spacingY._7,
        paddingTop: spacingY._7,
        borderTopWidth: 1,
        borderTopColor: colors.neutral100,
    },
    noteBadge: {
        flexDirection: "row",
        alignItems: "flex-start",
        gap: scale(6),
        backgroundColor: colors.primaryLight,
        borderRadius: radius._10,
        paddingHorizontal: scale(10),
        paddingVertical: verticalScale(6),
        marginTop: spacingY._5,
    },
    noteEditPill: {
        flexDirection: "row",
        alignItems: "center",
        gap: scale(4),
        backgroundColor: colors.neutral100,
        paddingHorizontal: scale(9),
        paddingVertical: verticalScale(4),
        borderRadius: radius.full,
    },
    noteBackdrop: {
        flex: 1,
        backgroundColor: "rgba(0,0,0,0.55)",
        alignItems: "center",
        justifyContent: "center",
        padding: spacingX._20,
    },
    noteCard: {
        width: "100%",
        maxWidth: scale(340),
        backgroundColor: colors.white,
        borderRadius: radius._20,
        padding: spacingX._20,
        gap: spacingY._10,
    },
    noteInput: {
        minHeight: verticalScale(82),
        backgroundColor: colors.neutral50,
        borderWidth: 1,
        borderColor: colors.neutral200,
        borderRadius: radius._12,
        padding: scale(12),
        fontSize: scale(13.5),
        color: colors.neutral900,
        textAlignVertical: "top",
    },
    noteCancelBtn: {
        paddingHorizontal: scale(12),
        paddingVertical: verticalScale(8),
        borderRadius: radius.full,
        backgroundColor: "#fff1f2",
    },
    noteSaveBtn: {
        paddingHorizontal: scale(16),
        paddingVertical: verticalScale(8),
        borderRadius: radius.full,
        backgroundColor: colors.primary,
    },
});
