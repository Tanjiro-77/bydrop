import { StyleSheet, TouchableOpacity, View } from 'react-native';
import React, { useRef, useEffect } from 'react';
import { Swipeable } from 'react-native-gesture-handler';
import { colors, radius, spacingX, spacingY } from "../constants/theme";
import Avatar from "./Avatar";
import Typo from "./Typo";
import { formatConversationRowDate } from "../utils/chatCache";
import { ConversationListItemProps } from "../types";
import { useAuth } from "../contexts/authContext";
import { scale, verticalScale } from "../utils/styling";
import { TextStyle } from 'react-native';
import * as Icons from "phosphor-react-native";
import { CHAT_FOLDER_META, ChatFolderTag, formatRichPreviewText } from "../utils/featureStorage";
import { hapticTap } from "../utils/haptics";

// ── Highlight matched text ──
const HighlightText = React.memo(({
    text,
    query,
    size = 14,
    color = colors.neutral800,
    fontWeight = "400",
    numberOfLines,
}: {
    text: string;
    query: string;
    size?: number;
    color?: string;
    fontWeight?: TextStyle['fontWeight'];
    numberOfLines?: number;
}) => {
    const safeText = typeof text === 'string' ? text : String(text ?? '');
    if (!query.trim()) {
        return (
            <Typo
                size={size}
                color={color}
                fontWeight={fontWeight}
                style={{ flexShrink: 1 }}
                textProps={{ numberOfLines, ellipsizeMode: "tail" }}
            >
                {safeText}
            </Typo>
        );
    }

    const escapedQuery = query.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const parts = safeText.split(new RegExp(`(${escapedQuery})`, 'gi'));

    return (
        <Typo
            size={size}
            color={color}
            fontWeight={fontWeight}
            style={{ flexShrink: 1 }}
            textProps={{ numberOfLines, ellipsizeMode: "tail" }}
        >
            {parts.map((part, i) =>
                part.toLowerCase() === query.trim().toLowerCase() ? (
                    <Typo
                        key={i}
                        size={size}
                        fontWeight="700"
                        color={colors.neutral900}
                        style={{ backgroundColor: colors.primaryLight, borderRadius: 2 }}
                    >
                        {part}
                    </Typo>
                ) : (
                    part
                )
            )}
        </Typo>
    );
});

const ConversationItem = ({
    item,
    showDivider,
    router,
    searchQuery = "",
    isOnline,
    typingUser,
    draftText,
    onLongPress,
    nickname,
    folderTag,
    isSelectionMode = false,
    isSelected = false,
    onToggleSelect,
    isArchived = false,
    onSwipePin,
    onSwipeToggleRead,
    onSwipeMute,
    onSwipeArchive,
    openSwipeRef,
}: ConversationListItemProps & { searchQuery?: string; nickname?: string; folderTag?: ChatFolderTag }) => {

    const { user: currentUser } = useAuth();
    const swipeRef = useRef<Swipeable | null>(null);

    useEffect(() => {
        if (isSelectionMode) {
            swipeRef.current?.close();
        }
    }, [isSelectionMode]);

    const lastMessage: any = item.lastMessage;
    const isDirect = item.type === 'direct';
    let avatar = item.avatar;
    const otherParticipant = isDirect
        ? (item.participants || []).find(p => p?._id !== currentUser?.id)
        : null;
    if (isDirect && otherParticipant) avatar = otherParticipant?.avatar;

    const displayName = nickname?.trim() || (isDirect ? otherParticipant?.name ?? "" : item?.name ?? "");

    const unreadCount = item.unreadCount || 0;
    const hasUnread = unreadCount > 0;
    const isMyLastMessage =
        lastMessage?.senderId === currentUser?.id ||
        lastMessage?.senderId?._id === currentUser?.id ||
        lastMessage?.sender?._id === currentUser?.id ||
        lastMessage?.sender?.id === currentUser?.id;

    const isVoice = !!lastMessage?.voiceUrl || lastMessage?.type === 'voice';
    const isImage = (!!lastMessage?.attachement || lastMessage?.type === 'image') && !lastMessage?.isViewOnce && lastMessage?.type !== 'video' && lastMessage?.type !== 'file';

    const getLastMessageContent = () => {
        if (!lastMessage) return "Tap to start chatting 👋";
        if (lastMessage.isDeleted) return "This message was deleted";
        if (lastMessage.isViewOnce) return "View-once photo";
        if (isVoice) return "Voice note";
        if (lastMessage.type === "video") return lastMessage.content || "Video";
        if (lastMessage.type === "location") return lastMessage.location?.label || "Location";
        if (lastMessage.type === "poll") return lastMessage.content ? `Poll: ${lastMessage.content}` : "Poll";
        if (lastMessage.type === "call") return lastMessage.callMeta?.kind === "video" ? "Video call" : "Voice call";
        if (lastMessage.type === "file") return lastMessage.attachmentMeta?.name || "Document";
        if (lastMessage.type === "checklist") return lastMessage.checklist?.title ? `✅ ${lastMessage.checklist.title}` : "✅ Checklist";
        if (isImage) {
            const isGif =
                lastMessage?.attachmentMeta?.mimeType === "image/gif" ||
                Boolean(lastMessage?.attachement && String(lastMessage.attachement).split("?")[0].toLowerCase().endsWith(".gif"));
            if (isGif) return lastMessage.content ? `GIF · ${lastMessage.content}` : "GIF";
            return lastMessage.content || "Photo";
        }
        return formatRichPreviewText(lastMessage.content) || "Attachment";
    };

    const openConversation = () => {
        hapticTap("medium");
        router.push({
            pathname: "/(main)/conversation",
            params: {
                id: item._id,
                name: item.name,
                avatar: item.avatar,
                type: item.type,
                participants: JSON.stringify(Array.isArray(item.participants) ? item.participants : []),
                admins: JSON.stringify(item.admins || []),
                createdBy: item.createdBy || "",
                disappearingSeconds: String(item.disappearingSeconds || 0),
            }
        });
    };

    const handleLongPress = () => {
        hapticTap("rigid");
        onLongPress?.(item);
    };

    const lastMessageDate = formatConversationRowDate(lastMessage?.createdAt);
    const lastMessageContent = getLastMessageContent();
    const isPinned = Boolean((item as any).isPinned);

    const closeSelf = () => {
        swipeRef.current?.close();
        if (openSwipeRef?.current?.id === item._id) {
            openSwipeRef.current = null;
        }
    };

    const renderLeftActions = () => (
        <View style={styles.swipeActionsRow}>
            <TouchableOpacity
                style={[styles.swipeActionBtn, { backgroundColor: "#f59e0b" }]}
                activeOpacity={0.85}
                onPress={() => {
                    hapticTap("rigid");
                    closeSelf();
                    onSwipePin?.(item);
                }}
            >
                <Icons.PushPin size={18} color={colors.white} weight="fill" />
                <Typo size={10.5} fontWeight="700" color={colors.white}>
                    {isPinned ? "Unpin" : "Pin"}
                </Typo>
            </TouchableOpacity>
            <TouchableOpacity
                style={[styles.swipeActionBtn, { backgroundColor: "#0284c7" }]}
                activeOpacity={0.85}
                onPress={() => {
                    hapticTap("medium");
                    closeSelf();
                    onSwipeToggleRead?.(item);
                }}
            >
                {hasUnread ? (
                    <Icons.EnvelopeOpen size={18} color={colors.white} weight="fill" />
                ) : (
                    <Icons.EnvelopeSimple size={18} color={colors.white} weight="fill" />
                )}
                <Typo size={10.5} fontWeight="700" color={colors.white}>
                    {hasUnread ? "Read" : "Unread"}
                </Typo>
            </TouchableOpacity>
        </View>
    );

    const renderRightActions = () => (
        <View style={styles.swipeActionsRow}>
            <TouchableOpacity
                style={[styles.swipeActionBtn, { backgroundColor: "#64748b" }]}
                activeOpacity={0.85}
                onPress={() => {
                    hapticTap("medium");
                    closeSelf();
                    onSwipeMute?.(item);
                }}
            >
                {item.isMuted ? (
                    <Icons.Bell size={18} color={colors.white} weight="fill" />
                ) : (
                    <Icons.BellSlash size={18} color={colors.white} weight="fill" />
                )}
                <Typo size={10.5} fontWeight="700" color={colors.white}>
                    {item.isMuted ? "Unmute" : "Mute"}
                </Typo>
            </TouchableOpacity>
            <TouchableOpacity
                style={[styles.swipeActionBtn, { backgroundColor: "#7c3aed" }]}
                activeOpacity={0.85}
                onPress={() => {
                    hapticTap("medium");
                    closeSelf();
                    onSwipeArchive?.(item);
                }}
            >
                <Icons.Archive size={18} color={colors.white} weight="fill" />
                <Typo size={10.5} fontWeight="700" color={colors.white}>
                    {isArchived ? "Unarchive" : "Archive"}
                </Typo>
            </TouchableOpacity>
        </View>
    );

    const rowCard = (
        <TouchableOpacity
            style={[
                styles.conversationItem,
                hasUnread && styles.conversationItemUnread,
                isSelected && { backgroundColor: "rgba(245, 158, 11, 0.14)" },
            ]}
            onPress={() => {
                if (openSwipeRef?.current) {
                    openSwipeRef.current.close();
                    openSwipeRef.current = null;
                    return;
                }
                if (isSelectionMode) {
                    hapticTap("light");
                    onToggleSelect?.(item._id);
                    return;
                }
                openConversation();
            }}
            onLongPress={handleLongPress}
            delayLongPress={300}
            activeOpacity={0.7}
        >
                {isSelectionMode && (
                    <View
                        style={{
                            width: scale(22),
                            height: scale(22),
                            borderRadius: radius.full,
                            borderWidth: 2,
                            borderColor: isSelected ? colors.primaryDark : colors.neutral400,
                            backgroundColor: isSelected ? colors.primary : colors.white,
                            alignItems: "center",
                            justifyContent: "center",
                            flexShrink: 0,
                        }}
                    >
                        {isSelected && <Icons.Check size={12} color={colors.black} weight="bold" />}
                    </View>
                )}
                {/* ── Avatar with Live Online Indicator ── */}
                <View style={styles.avatarWrap}>
                    <Avatar uri={avatar} size={52} isGroup={item.type === 'group'} />
                    {isDirect && isOnline && (
                        <View style={styles.onlineDot} />
                    )}
                </View>

                {/* ── Content Body ── */}
                <View style={styles.textContent}>
                    {/* Top row: Name + Pinned + Time */}
                    <View style={styles.topRow}>
                        <View style={styles.nameContainer}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, minWidth: 0 }}>
                                <HighlightText
                                    text={displayName}
                                    query={searchQuery}
                                    size={15.5}
                                    fontWeight={hasUnread ? "700" : "600"}
                                    color={colors.neutral900}
                                    numberOfLines={1}
                                />
                                {folderTag && CHAT_FOLDER_META[folderTag] && (
                                    <View style={{
                                        backgroundColor: CHAT_FOLDER_META[folderTag].bg,
                                        paddingHorizontal: scale(5),
                                        paddingVertical: 1,
                                        borderRadius: radius.full,
                                        flexShrink: 0,
                                    }}>
                                        <Typo size={9.5} fontWeight="800" color={CHAT_FOLDER_META[folderTag].color}>
                                            {CHAT_FOLDER_META[folderTag].emoji}
                                        </Typo>
                                    </View>
                                )}
                            </View>
                        </View>

                        <View style={styles.timeBadgeRow}>
                            {item.isMuted && (
                                <Icons.BellSlash
                                    size={verticalScale(13)}
                                    color={colors.neutral400}
                                    weight="fill"
                                />
                            )}
                            {item.pinnedMessages && item.pinnedMessages.length > 0 && (
                                <View style={styles.pinnedPill}>
                                    <Icons.PushPin
                                        size={verticalScale(11)}
                                        color={colors.primaryDark}
                                        weight="fill"
                                    />
                                </View>
                            )}
                            {lastMessageDate && (
                                <Typo
                                    size={11.5}
                                    color={hasUnread ? colors.primaryDark : colors.neutral400}
                                    fontWeight={hasUnread ? "700" : "500"}
                                >
                                    {lastMessageDate}
                                </Typo>
                            )}
                        </View>
                    </View>

                    {/* Bottom row: Delivery tick + media icon + preview + unread pill */}
                    <View style={styles.bottomRow}>
                        <View style={styles.previewWrap}>
                            {/* Delivery checkmarks if sent by me (neutral until real server read receipts exist) */}
                            {isMyLastMessage && (
                                <View style={styles.deliveryTickWrap}>
                                    <Icons.Check
                                        size={verticalScale(13)}
                                        color={colors.neutral400}
                                        weight="bold"
                                    />
                                </View>
                            )}

                            {/* Live Typing or Draft or Last Message Preview */}
                            {typingUser ? (
                                <View style={styles.liveTypingRow}>
                                    <View style={styles.liveTypingDot} />
                                    <Typo
                                        size={13.5}
                                        color={colors.green}
                                        fontWeight="700"
                                        style={{ flexShrink: 1 }}
                                        textProps={{ numberOfLines: 1, ellipsizeMode: "tail" }}
                                    >
                                        {isDirect ? "typing..." : `${typingUser} is typing...`}
                                    </Typo>
                                </View>
                            ) : draftText && !hasUnread ? (
                                <View style={styles.draftRow}>
                                    <Typo size={13.5} color={colors.rose} fontWeight="700">Draft: </Typo>
                                    <Typo
                                        size={13.5}
                                        color={colors.neutral600}
                                        fontWeight="500"
                                        style={{ flex: 1, flexShrink: 1 }}
                                        textProps={{ numberOfLines: 1, ellipsizeMode: "tail" }}
                                    >
                                        {draftText}
                                    </Typo>
                                </View>
                            ) : (
                                <>
                                    {/* Media Type Icon */}
                                    {isVoice && (
                                        <Icons.Microphone
                                            size={verticalScale(13)}
                                            color={colors.primaryDark}
                                            weight="fill"
                                            style={{ marginRight: 3 }}
                                        />
                                    )}
                                    {isImage && (
                                        <Icons.Image
                                            size={verticalScale(13)}
                                            color={colors.primaryDark}
                                            weight="fill"
                                            style={{ marginRight: 3 }}
                                        />
                                    )}

                                    <HighlightText
                                        text={lastMessageContent}
                                        query={searchQuery}
                                        size={13.5}
                                        color={hasUnread ? colors.neutral900 : colors.neutral500}
                                        fontWeight={hasUnread ? "600" : "400"}
                                        numberOfLines={1}
                                    />
                                </>
                            )}
                        </View>

                        {/* Unread count badge */}
                        {hasUnread && (
                            <View style={styles.unreadBadge}>
                                <Typo size={10.5} fontWeight="800" color={colors.white}>
                                    {unreadCount > 99 ? "99+" : unreadCount}
                                </Typo>
                            </View>
                        )}
                    </View>
                </View>
            </TouchableOpacity>
    );

    return (
        <View>
            {isSelectionMode ? (
                rowCard
            ) : (
                <Swipeable
                    ref={swipeRef}
                    enabled={!isSelectionMode}
                    friction={2}
                    leftThreshold={36}
                    rightThreshold={36}
                    overshootLeft={false}
                    overshootRight={false}
                    activeOffsetX={[-18, 18]}
                    failOffsetY={[-12, 12]}
                    renderLeftActions={renderLeftActions}
                    renderRightActions={renderRightActions}
                    onSwipeableWillOpen={() => {
                        hapticTap("light");
                        if (openSwipeRef?.current && openSwipeRef.current.id !== item._id) {
                            openSwipeRef.current.close();
                        }
                        if (openSwipeRef) {
                            openSwipeRef.current = {
                                id: item._id,
                                close: () => swipeRef.current?.close(),
                            };
                        }
                    }}
                    onSwipeableClose={() => {
                        if (openSwipeRef?.current?.id === item._id) {
                            openSwipeRef.current = null;
                        }
                    }}
                >
                    {rowCard}
                </Swipeable>
            )}

            {showDivider && (
                <View style={styles.divider} />
            )}
        </View>
    );
};

export default React.memo(ConversationItem, (prev, next) => {
    return (
        prev.item._id === next.item._id &&
        prev.item.name === next.item.name &&
        prev.item.avatar === next.item.avatar &&
        prev.item.unreadCount === next.item.unreadCount &&
        prev.item.isMuted === next.item.isMuted &&
        (prev.item as any).isPinned === (next.item as any).isPinned &&
        prev.item.pinnedMessages?.length === next.item.pinnedMessages?.length &&
        prev.item.lastMessage?.content === next.item.lastMessage?.content &&
        prev.item.lastMessage?.createdAt === next.item.lastMessage?.createdAt &&
        prev.item.lastMessage?.voiceUrl === next.item.lastMessage?.voiceUrl &&
        prev.item.lastMessage?.attachement === next.item.lastMessage?.attachement &&
        prev.item.lastMessage?.isDeleted === next.item.lastMessage?.isDeleted &&
        prev.item.lastMessage?.type === next.item.lastMessage?.type &&
        prev.item.lastMessage?.senderId === next.item.lastMessage?.senderId &&
        (prev.item.lastMessage as any)?.isViewOnce === (next.item.lastMessage as any)?.isViewOnce &&
        prev.item.participants?.length === next.item.participants?.length &&
        prev.showDivider === next.showDivider &&
        prev.searchQuery === next.searchQuery &&
        prev.isOnline === next.isOnline &&
        prev.typingUser === next.typingUser &&
        prev.draftText === next.draftText &&
        prev.onLongPress === next.onLongPress &&
        prev.onSwipePin === next.onSwipePin &&
        prev.onSwipeToggleRead === next.onSwipeToggleRead &&
        prev.onSwipeMute === next.onSwipeMute &&
        prev.onSwipeArchive === next.onSwipeArchive &&
        prev.nickname === next.nickname &&
        prev.folderTag === next.folderTag &&
        prev.isSelectionMode === next.isSelectionMode &&
        prev.isSelected === next.isSelected &&
        prev.isArchived === next.isArchived
    );
});

const styles = StyleSheet.create({
    swipeActionsRow: {
        flexDirection: "row",
        alignItems: "stretch",
        marginVertical: verticalScale(1),
    },
    swipeActionBtn: {
        width: scale(68),
        alignItems: "center",
        justifyContent: "center",
        gap: 3,
        paddingHorizontal: 4,
    },
    conversationItem: {
        backgroundColor: colors.white,
        flexDirection: "row",
        alignItems: "center",
        gap: spacingX._12,
        paddingVertical: verticalScale(13),
        paddingHorizontal: spacingX._10,
        borderRadius: radius._15,
        marginVertical: verticalScale(1),
    },
    conversationItemUnread: {
        backgroundColor: "rgba(254, 243, 199, 0.35)",
    },
    avatarWrap: {
        position: 'relative',
        shadowColor: colors.black,
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.08,
        shadowRadius: 4,
        elevation: 2,
    },
    onlineDot: {
        position: 'absolute',
        bottom: 0,
        right: 0,
        width: verticalScale(14),
        height: verticalScale(14),
        borderRadius: radius.full,
        backgroundColor: "#22c55e",
        borderWidth: 2.5,
        borderColor: colors.white,
    },
    textContent: {
        flex: 1,
        minWidth: 0,
        gap: spacingY._4,
    },
    topRow: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: spacingX._8,
    },
    nameContainer: {
        flex: 1,
        minWidth: 0,
    },
    timeBadgeRow: {
        flexDirection: 'row',
        alignItems: 'center',
        flexShrink: 0,
        gap: scale(5),
    },
    pinnedPill: {
        backgroundColor: colors.primaryLight,
        borderRadius: radius.full,
        paddingHorizontal: scale(5),
        paddingVertical: verticalScale(2),
        borderWidth: 1,
        borderColor: "rgba(245, 158, 11, 0.2)",
    },
    bottomRow: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: spacingX._10,
    },
    previewWrap: {
        flex: 1,
        minWidth: 0,
        flexDirection: 'row',
        alignItems: 'center',
    },
    deliveryTickWrap: {
        marginRight: scale(4),
        flexShrink: 0,
    },
    liveTypingRow: {
        flex: 1,
        minWidth: 0,
        flexDirection: 'row',
        alignItems: 'center',
        gap: scale(6),
    },
    liveTypingDot: {
        width: 7,
        height: 7,
        borderRadius: 4,
        backgroundColor: colors.green,
        flexShrink: 0,
    },
    draftRow: {
        flex: 1,
        minWidth: 0,
        flexDirection: 'row',
        alignItems: 'center',
    },
    divider: {
        height: StyleSheet.hairlineWidth,
        backgroundColor: colors.neutral200,
        marginLeft: scale(68),
        marginRight: spacingX._10,
    },
    unreadBadge: {
        backgroundColor: colors.primary,
        borderRadius: radius.full,
        minWidth: scale(20),
        height: scale(20),
        alignItems: "center",
        justifyContent: "center",
        paddingHorizontal: scale(5),
        flexShrink: 0,
        shadowColor: colors.primaryDark,
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.25,
        shadowRadius: 3,
        elevation: 3,
    },
});
