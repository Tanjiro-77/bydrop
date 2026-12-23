/**
 * frontend/app/(main)/contactProfile.tsx
 *
 * Rich Contact & Group Profile Detail Screen (V3.4.0 Flagship Feature).
 * Displays full contact avatar, online status, bio, encryption verification,
 * quick call shortcuts, media preview shortcuts, and secret vault toggle.
 */

import React, { useState, useEffect } from "react";
import {
    View,
    StyleSheet,
    TouchableOpacity,
    ScrollView,
    Platform,
    Share,
    TextInput,
    Modal,
    ActivityIndicator,
} from "react-native";
import * as Clipboard from "expo-clipboard";
import { BubblyAlert } from "../../components/BubblyAlert";
import { useLocalSearchParams, useRouter } from "expo-router";
import * as Icons from "phosphor-react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import ScreenWrapper from "../../components/ScreenWrapper";
import Typo from "../../components/Typo";
import BackButton from "../../components/BackButton";
import Avatar from "../../components/Avatar";
import { colors, radius, spacingX, spacingY } from "../../constants/theme";
import { scale, verticalScale } from "../../utils/styling";
import { hapticTap } from "../../utils/haptics";
import {
    callInvite,
    toggleMuteConversation,
    onConversationMuted,
    getConversations,
    getGroupInvite,
    regenerateInvite,
    getUserStatus,
    onUserStatus,
    deleteConversation,
} from "../../socket/socketEvents";
import { ReportContentModal } from "../../components/ReportContentModal";
import { BydropQrSvg } from "../../components/BydropQrSvg";
import { ProfileCardSkeleton } from "../../components/SkeletonLoader";
import moment from "moment";
import { useAuth } from "../../contexts/authContext";
import {
    CHAT_FOLDER_META,
    ChatFolderTag,
    getChatTagsMap,
    getContactNotesMap,
    getNicknamesMap,
    setChatTag,
    setContactNote,
    setEntityNickname,
} from "../../utils/featureStorage";
import { ChatScratchpadModal } from "../../components/ConversationFeatureModals";
import { computeSafetyNumber, ensureIdentityKeyPair, fetchBatchPublicKeys } from "../../utils/e2ee";

const ContactProfileScreen = () => {
    const router = useRouter();
    const { user: currentUser } = useAuth();
    const { userId, name, avatar, isDirect, conversationId } = useLocalSearchParams();
    const userIdStr = Array.isArray(userId) ? userId[0] : (userId as string);
    const conversationIdStr = Array.isArray(conversationId) ? conversationId[0] : (conversationId as string);
    const nameStr = Array.isArray(name) ? name[0] : (name as string);

    const [isOnline, setIsOnline] = useState(false);
    const [lastSeen, setLastSeen] = useState<string | null>(null);
    const [isLocked, setIsLocked] = useState(false);
    const [isMuted, setIsMuted] = useState(false);
    const [contactCustomStatus, setContactCustomStatus] = useState<{ emoji?: string; text?: string } | null>(null);
    const [nicknameInput, setNicknameInput] = useState("");
    const [noteInput, setNoteInput] = useState("");
    const [folderTag, setFolderTag] = useState<ChatFolderTag | null>(null);
    const [showScratchpad, setShowScratchpad] = useState(false);
    const [safetyNumber, setSafetyNumber] = useState<string | null>(null);
    const [loadingSafety, setLoadingSafety] = useState<boolean>(() => Boolean(userIdStr && isDirect !== "false"));
    const [showReportModal, setShowReportModal] = useState(false);
    const [groupInviteCode, setGroupInviteCode] = useState<string | null>(null);
    const [isGroupAdmin, setIsGroupAdmin] = useState(false);
    const [showGroupQrModal, setShowGroupQrModal] = useState(false);
    const [loadingGroupQr, setLoadingGroupQr] = useState(false);
    const [copiedGroupLink, setCopiedGroupLink] = useState(false);

    useEffect(() => {
        if (!currentUser?.id || !userIdStr || isDirect === "false") {
            Promise.resolve().then(() => setLoadingSafety(false));
            return;
        }
        let cancelled = false;
        Promise.resolve().then(() => setLoadingSafety(true));
        const timer = setTimeout(() => {
            if (!cancelled) setLoadingSafety(false);
        }, 3000);
        Promise.all([
            ensureIdentityKeyPair(currentUser.id),
            fetchBatchPublicKeys([userIdStr]),
        ]).then(([myKeys, peerMap]) => {
            if (cancelled) return;
            clearTimeout(timer);
            setLoadingSafety(false);
            const peerPub = peerMap[userIdStr]?.publicKey;
            if (myKeys?.publicKey && peerPub) {
                setSafetyNumber(computeSafetyNumber(currentUser.id!, myKeys.publicKey, userIdStr, peerPub));
            }
        }).catch(() => {
            if (!cancelled) {
                clearTimeout(timer);
                setLoadingSafety(false);
            }
        });
        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [currentUser?.id, userIdStr, isDirect]);

    const entityKey = conversationIdStr || userIdStr;

    useEffect(() => {
        if (!entityKey) return;
        Promise.all([getNicknamesMap(), getContactNotesMap(), getChatTagsMap()]).then(([nicks, notes, tags]) => {
            setNicknameInput(nicks[conversationIdStr] || nicks[userIdStr] || "");
            setNoteInput(notes[entityKey] || "");
            setFolderTag(tags[conversationIdStr] || null);
        });
    }, [entityKey, conversationIdStr, userIdStr]);

    const displayName = nicknameInput.trim() || nameStr || "Contact";
    const isDirectChat = isDirect !== "false";

    const lockedStorageKey = currentUser?.id ? `@bydrop_locked_chats_${currentUser.id}` : "@bydrop_locked_chats";

    // ── Check Vault Lock Status ──
    useEffect(() => {
        if (!conversationIdStr) return;
        AsyncStorage.getItem(lockedStorageKey)
            .then((stored) => {
                if (stored) {
                    try {
                        const list = JSON.parse(stored);
                        if (Array.isArray(list) && list.includes(conversationIdStr)) {
                            setIsLocked(true);
                        }
                    } catch (_) {}
                }
            })
            .catch(() => {});
    }, [conversationIdStr, lockedStorageKey]);

    // ── Listen for User Online Status ──
    useEffect(() => {
        if (!userIdStr || !isDirectChat) return;

        const liveHandler = (data: { userId: string; isOnline: boolean; lastSeen?: string }) => {
            if (data.userId === userIdStr) {
                setIsOnline(data.isOnline);
                if (data.lastSeen) setLastSeen(data.lastSeen);
            }
        };

        const initialHandler = (res: any) => {
            if (res?.success && res.data && res.data.userId === userIdStr) {
                setIsOnline(!!res.data.isOnline);
                if (res.data.lastSeen !== undefined) setLastSeen(res.data.lastSeen || null);
                if (res.data.customStatus) setContactCustomStatus(res.data.customStatus);
            }
        };

        onUserStatus(liveHandler);
        getUserStatus(initialHandler);
        getUserStatus({ userId: userIdStr });

        return () => {
            onUserStatus(liveHandler, true);
            getUserStatus(initialHandler, true);
        };
    }, [userIdStr, isDirectChat]);

    // ── Hydrate Mute State & Group Invite State ──
    useEffect(() => {
        if (!conversationIdStr) return;
        const convHandler = (res: any) => {
            if (!res?.success || !Array.isArray(res.data)) return;
            const found = res.data.find((c: any) => c._id === conversationIdStr);
            if (found) {
                setIsMuted(Boolean(found.isMuted));
                if (found.inviteCode) setGroupInviteCode(found.inviteCode);
                if (!isDirectChat && currentUser?.id) {
                    const myId = String(currentUser.id);
                    const creatorMatch = String(found.createdBy || "") === myId;
                    const adminMatch = Array.isArray(found.admins) &&
                        found.admins.some((a: any) => String(a?._id || a) === myId);
                    setIsGroupAdmin(creatorMatch || adminMatch);
                }
            }
        };
        const muteHandler = (res: any) => {
            if (res?.success && res.data?.conversationId === conversationIdStr) {
                setIsMuted(Boolean(res.data.isMuted));
            }
        };
        const inviteReadHandler = (res: any) => {
            setLoadingGroupQr(false);
            if (res?.success && res.data?.inviteCode) {
                setGroupInviteCode(res.data.inviteCode);
                if (typeof res.data.isAdmin === "boolean") setIsGroupAdmin(res.data.isAdmin);
            }
        };
        const inviteRotHandler = (res: any) => {
            setLoadingGroupQr(false);
            if (res?.success && res.data?.inviteCode) {
                setGroupInviteCode(res.data.inviteCode);
                hapticTap("celebration");
            } else if (res && res.success === false) {
                BubblyAlert.alert("Invite", res.msg || "Could not regenerate invite");
            }
        };
        getConversations(convHandler);
        onConversationMuted(muteHandler);
        if (!isDirectChat) {
            getGroupInvite(inviteReadHandler);
            regenerateInvite(inviteRotHandler);
        }
        getConversations(null);
        return () => {
            getConversations(convHandler, true);
            onConversationMuted(muteHandler, true);
            if (!isDirectChat) {
                getGroupInvite(inviteReadHandler, true);
                regenerateInvite(inviteRotHandler, true);
            }
        };
    }, [conversationIdStr, isDirectChat, currentUser?.id]);

    const openGroupQrModal = () => {
        if (!conversationIdStr || isDirectChat) return;
        hapticTap("medium");
        setShowGroupQrModal(true);
        if (!groupInviteCode) {
            setLoadingGroupQr(true);
        }
        getGroupInvite({ conversationId: conversationIdStr });
    };

    // ── Call Handlers ──
    const handleStartCall = (kind: "voice" | "video") => {
        if (!conversationIdStr || !userIdStr || !currentUser) {
            BubblyAlert.alert("Call Unavailable", "Unable to place call at this moment.");
            return;
        }
        const { isSocketConnected } = require("../../socket/socketEvents");
        if (!isSocketConnected()) {
            BubblyAlert.alert("Offline", "Connect to the internet to place a call.");
            return;
        }
        hapticTap("boom");
        callInvite({
            conversationId: conversationIdStr,
            calleeId: userIdStr,
            kind,
        });
        if (router.canGoBack()) router.back();
        else router.replace("/(main)/home");
    };

    // ── Vault Lock Toggle ──
    const handleToggleVault = async () => {
        if (!conversationIdStr) return;
        try {
            const stored = await AsyncStorage.getItem(lockedStorageKey);
            let list: string[] = [];
            if (stored) {
                try {
                    list = JSON.parse(stored);
                } catch (_) {}
            }

            if (isLocked) {
                list = list.filter((id) => id !== conversationIdStr);
                await AsyncStorage.setItem(lockedStorageKey, JSON.stringify(list));
                hapticTap("medium");
                setIsLocked(false);
                BubblyAlert.alert("Chat Unlocked", "Conversation removed from your Secret Vault.");
            } else {
                if (!list.includes(conversationIdStr)) {
                    list.push(conversationIdStr);
                }
                await AsyncStorage.setItem(lockedStorageKey, JSON.stringify(list));
                hapticTap("rigid");
                setIsLocked(true);
                BubblyAlert.alert("Chat Locked 🔒", "Conversation is now hidden in your Secret Vault.");
            }
        } catch (_) {
            hapticTap("error");
            BubblyAlert.alert("Error", "Could not update vault lock.");
        }
    };

    // ── Mute Toggle ──
    const handleMuteOptions = () => {
        if (!conversationIdStr) return;
        hapticTap("medium");
        BubblyAlert.alert(
            "Mute Notifications",
            "Choose duration to mute notifications:",
            [
                {
                    text: "8 Hours",
                    onPress: () => {
                        hapticTap("medium");
                        toggleMuteConversation({ conversationId: conversationIdStr, durationHours: 8 });
                        setIsMuted(true);
                    },
                },
                {
                    text: "1 Week",
                    onPress: () => {
                        hapticTap("medium");
                        toggleMuteConversation({ conversationId: conversationIdStr, durationHours: 168 });
                        setIsMuted(true);
                    },
                },
                {
                    text: "Always",
                    onPress: () => {
                        hapticTap("medium");
                        toggleMuteConversation({ conversationId: conversationIdStr, durationHours: 0 });
                        setIsMuted(true);
                    },
                },
                {
                    text: "Unmute",
                    onPress: () => {
                        hapticTap("success");
                        toggleMuteConversation({ conversationId: conversationIdStr, unmute: true });
                        setIsMuted(false);
                    },
                },
                { text: "Cancel", style: "cancel" },
            ]
        );
    };

    // ── Share Contact Card ──
    const handleShareContact = async () => {
        hapticTap("medium");
        try {
            const shareLink = userIdStr ? `https://bydropp.vercel.app/u/${userIdStr}` : "";
            const message = shareLink
                ? `Connect with ${displayName} on Bydrop Messenger: ${shareLink}`
                : `Connect with ${displayName} on Bydrop Messenger!`;
            await Share.share({
                title: `Contact - ${displayName}`,
                message,
            });
        } catch (_) {}
    };

    return (
        <ScreenWrapper showPattern={true} bgOpacity={0.6}>
            <View style={styles.container}>
                {/* ── Top App Bar ── */}
                <View style={styles.topBar}>
                    <BackButton iconSize={22} />
                    <Typo size={17} fontWeight="700" color={colors.white} style={{ flex: 1, textAlign: "center" }} textProps={{ numberOfLines: 1 }}>
                        {isDirectChat ? "Contact Info" : "Group Info"}
                    </Typo>
                    <TouchableOpacity onPress={handleShareContact} activeOpacity={0.7} style={styles.iconBtn} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                        <Icons.ShareNetwork size={verticalScale(20)} color={colors.white} weight="bold" />
                    </TouchableOpacity>
                </View>

                {/* ── Content Card ── */}
                <View style={styles.sheet}>
                <ScrollView
                    showsVerticalScrollIndicator={false}
                    contentContainerStyle={styles.scrollContent}
                >
                    {/* ── Hero Profile ── */}
                    <View style={styles.heroSection}>
                        <View style={styles.avatarWrap}>
                            <Avatar uri={avatar as string} size={96} isGroup={!isDirectChat} />
                            {isDirectChat && isOnline && <View style={styles.onlineBadge} />}
                        </View>
                        <Typo size={22} fontWeight="800" color={colors.neutral900} style={styles.nameText}>
                            {displayName}
                        </Typo>
                        <Typo size={13} color={colors.neutral500} fontWeight="500">
                            {isDirectChat
                                ? isOnline
                                    ? "Active Now 🟢"
                                    : lastSeen
                                    ? `Last seen ${moment(lastSeen).fromNow()}`
                                    : "Bydrop Contact ✨"
                                : "Group Conversation 👥"}
                        </Typo>
                        {!!(contactCustomStatus?.text || contactCustomStatus?.emoji) && (
                            <View style={{ backgroundColor: colors.primaryLight, paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.full }}>
                                <Typo size={12} fontWeight="700" color={colors.primaryDark}>
                                    {contactCustomStatus.emoji || "💬"} {contactCustomStatus.text}
                                </Typo>
                            </View>
                        )}
                    </View>

                    {/* ── Quick Action Dock ── */}
                    <View style={styles.actionDock}>
                        {isDirectChat && (
                            <>
                                <TouchableOpacity
                                    style={styles.actionItem}
                                    onPress={() => handleStartCall("voice")}
                                    activeOpacity={0.75}
                                >
                                    <View style={styles.actionCircle}>
                                        <Icons.Phone size={22} color={colors.primaryDark} weight="fill" />
                                    </View>
                                    <Typo size={11.5} fontWeight="600" color={colors.neutral700}>Audio</Typo>
                                </TouchableOpacity>

                                <TouchableOpacity
                                    style={styles.actionItem}
                                    onPress={() => handleStartCall("video")}
                                    activeOpacity={0.75}
                                >
                                    <View style={styles.actionCircle}>
                                        <Icons.VideoCamera size={22} color={colors.primaryDark} weight="fill" />
                                    </View>
                                    <Typo size={11.5} fontWeight="600" color={colors.neutral700}>Video</Typo>
                                </TouchableOpacity>
                            </>
                        )}

                        {!isDirectChat && (
                            <TouchableOpacity
                                style={styles.actionItem}
                                onPress={openGroupQrModal}
                                activeOpacity={0.75}
                            >
                                <View style={styles.actionCircle}>
                                    <Icons.QrCode size={22} color={colors.primaryDark} weight="fill" />
                                </View>
                                <Typo size={11.5} fontWeight="600" color={colors.neutral700}>Group QR</Typo>
                            </TouchableOpacity>
                        )}

                        <TouchableOpacity
                            style={styles.actionItem}
                            onPress={() => {
                                router.push({
                                    pathname: "/(main)/sharedMedia",
                                    params: {
                                        conversationId: conversationIdStr,
                                        name: displayName,
                                    },
                                });
                            }}
                            activeOpacity={0.75}
                        >
                            <View style={styles.actionCircle}>
                                <Icons.Images size={22} color={colors.primaryDark} weight="fill" />
                            </View>
                            <Typo size={11.5} fontWeight="600" color={colors.neutral700}>Media</Typo>
                        </TouchableOpacity>

                        <TouchableOpacity
                            style={styles.actionItem}
                            onPress={handleMuteOptions}
                            activeOpacity={0.75}
                        >
                            <View style={[styles.actionCircle, isMuted && styles.actionCircleActive]}>
                                <Icons.BellSlash size={22} color={isMuted ? colors.white : colors.primaryDark} weight="fill" />
                            </View>
                            <Typo size={11.5} fontWeight="600" color={colors.neutral700}>
                                {isMuted ? "Muted" : "Mute"}
                            </Typo>
                        </TouchableOpacity>

                        <TouchableOpacity
                            style={styles.actionItem}
                            onPress={handleToggleVault}
                            activeOpacity={0.75}
                        >
                            <View style={[styles.actionCircle, isLocked && styles.actionCircleActive]}>
                                <Icons.LockKey size={22} color={isLocked ? colors.white : colors.primaryDark} weight="fill" />
                            </View>
                            <Typo size={11.5} fontWeight="600" color={colors.neutral700}>
                                {isLocked ? "Locked" : "Vault"}
                            </Typo>
                        </TouchableOpacity>
                    </View>

                    {/* ── Private Nickname, Notes & Folder Tag ── */}
                    <View style={styles.card}>
                        <Typo size={12} fontWeight="700" color={colors.neutral400} style={styles.cardHeader}>
                            PERSONALIZE CONTACT
                        </Typo>
                        <TextInput
                            style={{
                                backgroundColor: colors.neutral50,
                                borderWidth: 1,
                                borderColor: colors.neutral200,
                                borderRadius: radius._12,
                                paddingHorizontal: spacingX._12,
                                paddingVertical: verticalScale(9),
                                fontSize: verticalScale(13.5),
                                color: colors.neutral900,
                            }}
                            placeholder={`Set private nickname for ${nameStr || "contact"}...`}
                            placeholderTextColor={colors.neutral400}
                            value={nicknameInput}
                            onChangeText={setNicknameInput}
                            maxLength={40}
                        />
                        <TextInput
                            style={{
                                backgroundColor: colors.neutral50,
                                borderWidth: 1,
                                borderColor: colors.neutral200,
                                borderRadius: radius._12,
                                paddingHorizontal: spacingX._12,
                                paddingVertical: verticalScale(9),
                                fontSize: verticalScale(13),
                                color: colors.neutral900,
                                minHeight: verticalScale(56),
                                textAlignVertical: "top",
                            }}
                            placeholder="Private note (timezone, role, birthday)..."
                            placeholderTextColor={colors.neutral400}
                            value={noteInput}
                            onChangeText={setNoteInput}
                            multiline
                            maxLength={250}
                        />
                        {!!conversationIdStr && (
                            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                                {(["work", "friends", "family", "vip"] as ChatFolderTag[]).map((t) => {
                                    const meta = CHAT_FOLDER_META[t];
                                    const active = folderTag === t;
                                    return (
                                        <TouchableOpacity
                                            key={t}
                                            onPress={async () => {
                                                hapticTap("medium");
                                                const nextTag = active ? null : t;
                                                setFolderTag(nextTag);
                                                await setChatTag(conversationIdStr, nextTag);
                                            }}
                                            style={{
                                                backgroundColor: active ? meta.bg : colors.neutral100,
                                                borderWidth: 1,
                                                borderColor: active ? meta.color : colors.neutral200,
                                                borderRadius: radius.full,
                                                paddingHorizontal: 10,
                                                paddingVertical: 5,
                                            }}
                                        >
                                            <Typo size={11.5} fontWeight="700" color={active ? meta.color : colors.neutral600}>
                                                {meta.emoji} {meta.label}
                                            </Typo>
                                        </TouchableOpacity>
                                    );
                                })}
                            </View>
                        )}
                        <TouchableOpacity
                            style={{
                                backgroundColor: colors.primary,
                                borderRadius: radius.full,
                                paddingVertical: verticalScale(9),
                                alignItems: "center",
                            }}
                            onPress={async () => {
                                await setEntityNickname(entityKey, nicknameInput);
                                await setContactNote(entityKey, noteInput);
                                hapticTap("success");
                                BubblyAlert.alert("Saved ✨", "Private nickname and note updated.");
                            }}
                        >
                            <Typo size={13} fontWeight="800" color={colors.black}>Save Nickname & Note</Typo>
                        </TouchableOpacity>

                        {!!conversationIdStr && (
                            <TouchableOpacity
                                style={{
                                    backgroundColor: colors.neutral100,
                                    borderRadius: radius.full,
                                    paddingVertical: verticalScale(9),
                                    alignItems: "center",
                                    borderWidth: 1,
                                    borderColor: colors.neutral200,
                                }}
                                onPress={() => {
                                    hapticTap("medium");
                                    setShowScratchpad(true);
                                }}
                            >
                                <Typo size={13} fontWeight="700" color={colors.neutral800}>📝 Open Private Chat Scratchpad</Typo>
                            </TouchableOpacity>
                        )}
                    </View>

                    <ChatScratchpadModal
                        visible={showScratchpad}
                        conversationId={conversationIdStr || entityKey}
                        chatName={displayName}
                        onClose={() => setShowScratchpad(false)}
                    />

                    {/* ── About & Bio Section ── */}
                    <View style={styles.card}>
                        <Typo size={12} fontWeight="700" color={colors.neutral400} style={styles.cardHeader}>
                            ABOUT & STATUS
                        </Typo>
                        <View style={styles.cardRow}>
                            <Icons.Sparkle size={18} color={colors.primaryDark} weight="fill" />
                            <View style={{ flex: 1 }}>
                                <Typo size={14.5} fontWeight="600" color={colors.neutral900}>
                                    Available on Bydrop ✨
                                </Typo>
                                <Typo size={11.5} color={colors.neutral400} style={{ marginTop: 2 }}>
                                    Joined Bydrop Flagship Edition
                                </Typo>
                            </View>
                        </View>
                    </View>

                    {/* ── Security & Encryption Section ── */}
                    <View style={styles.card}>
                        <Typo size={12} fontWeight="700" color={colors.neutral400} style={styles.cardHeader}>
                            SECURITY & ENCRYPTION
                        </Typo>
                        <View style={styles.cardRow}>
                            <Icons.ShieldCheck size={20} color={colors.green} weight="fill" />
                            <View style={{ flex: 1 }}>
                                <Typo size={14} fontWeight="700" color={colors.neutral900}>
                                    End-to-End Encrypted 🔒
                                </Typo>
                                <Typo size={11.5} color={colors.neutral500} style={{ marginTop: 3, lineHeight: 16 }}>
                                    Messages use X25519 + XSalsa20-Poly1305 end-to-end encryption.
                                </Typo>
                                {safetyNumber ? (
                                    <View style={{ marginTop: 8, padding: 8, borderRadius: 8, backgroundColor: colors.neutral100 }}>
                                        <Typo size={10} fontWeight="700" color={colors.neutral400}>
                                            SAFETY NUMBER
                                        </Typo>
                                        <Typo size={11} fontWeight="600" color={colors.neutral800} style={{ marginTop: 2, letterSpacing: 0.6 }}>
                                            {safetyNumber}
                                        </Typo>
                                    </View>
                                ) : loadingSafety ? (
                                    <ProfileCardSkeleton />
                                ) : null}
                            </View>
                        </View>
                    </View>

                    {/* ── Shortcuts Section ── */}
                    <View style={styles.card}>
                        <Typo size={12} fontWeight="700" color={colors.neutral400} style={styles.cardHeader}>
                            CONVERSATION TOOLS
                        </Typo>

                        <TouchableOpacity
                            style={styles.toolRow}
                            onPress={() => {
                                hapticTap("medium");
                                router.push({
                                    pathname: "/(main)/sharedMedia",
                                    params: { conversationId: conversationIdStr, name: displayName },
                                });
                            }}
                            activeOpacity={0.7}
                        >
                            <Icons.FileText size={18} color={colors.primaryDark} weight="bold" />
                            <Typo size={14} fontWeight="600" color={colors.neutral800} style={{ flex: 1 }}>
                                Media, Links and Docs
                            </Typo>
                            <Icons.CaretRight size={16} color={colors.neutral400} />
                        </TouchableOpacity>

                        {!isDirectChat && (
                            <TouchableOpacity
                                style={styles.toolRow}
                                onPress={openGroupQrModal}
                                activeOpacity={0.7}
                            >
                                <Icons.QrCode size={18} color={colors.primaryDark} weight="bold" />
                                <Typo size={14} fontWeight="600" color={colors.neutral800} style={{ flex: 1 }}>
                                    Group QR Code
                                </Typo>
                                <Icons.CaretRight size={16} color={colors.neutral400} />
                            </TouchableOpacity>
                        )}

                        <TouchableOpacity
                            style={styles.toolRow}
                            onPress={() => {
                                hapticTap("medium");
                                router.push("/(main)/starredMessages");
                            }}
                            activeOpacity={0.7}
                        >
                            <Icons.Star size={18} color="#f59e0b" weight="fill" />
                            <Typo size={14} fontWeight="600" color={colors.neutral800} style={{ flex: 1 }}>
                                Starred Messages
                            </Typo>
                            <Icons.CaretRight size={16} color={colors.neutral400} />
                        </TouchableOpacity>

                        <TouchableOpacity
                            style={styles.toolRow}
                            onPress={handleToggleVault}
                            activeOpacity={0.7}
                        >
                            <Icons.LockSimple size={18} color={colors.rose} weight="fill" />
                            <Typo size={14} fontWeight="600" color={colors.neutral800} style={{ flex: 1 }}>
                                {isLocked ? "Unlock from Secret Vault" : "Lock in Secret Chat Vault"}
                            </Typo>
                            <Icons.CaretRight size={16} color={colors.neutral400} />
                        </TouchableOpacity>
                    </View>

                    {/* ── Danger Zone ── */}
                    <View style={[styles.card, { marginBottom: verticalScale(40) }]}>
                        <TouchableOpacity
                            style={[styles.dangerRow, { marginBottom: spacingY._10 }]}
                            onPress={() => {
                                hapticTap("warning");
                                setShowReportModal(true);
                            }}
                            activeOpacity={0.7}
                        >
                            <Icons.Flag size={18} color={colors.rose} weight="fill" />
                            <Typo size={14} fontWeight="700" color={colors.rose}>
                                {isDirectChat ? "Report User" : "Report Group"}
                            </Typo>
                        </TouchableOpacity>

                        <TouchableOpacity
                            style={styles.dangerRow}
                            onPress={() => {
                                hapticTap("warning");
                                BubblyAlert.alert(
                                    "Clear Chat",
                                    "Are you sure you want to clear message history from this conversation?",
                                    [
                                        { text: "Cancel", style: "cancel" },
                                        {
                                            text: "Clear & Hide",
                                            style: "destructive",
                                            onPress: async () => {
                                                hapticTap("heavy");
                                                if (conversationIdStr) {
                                                    deleteConversation({ conversationId: conversationIdStr });
                                                    await AsyncStorage.removeItem(`@bydrop_draft_${conversationIdStr}`).catch(() => {});
                                                    await AsyncStorage.removeItem(`@bydrop_outbox_${conversationIdStr}`).catch(() => {});
                                                    await AsyncStorage.removeItem(`@bydrop_disappearing_${conversationIdStr}`).catch(() => {});
                                                    await AsyncStorage.removeItem(`@bydrop_custom_wallpaper_${conversationIdStr}`).catch(() => {});
                                                }
                                                if (router.canDismiss?.()) router.dismissAll();
                                                router.replace("/(main)/home");
                                            },
                                        },
                                    ]
                                );
                            }}
                            activeOpacity={0.7}
                        >
                            <Icons.Trash size={18} color={colors.rose} weight="bold" />
                            <Typo size={14} fontWeight="700" color={colors.rose}>
                                Clear Chat History
                            </Typo>
                        </TouchableOpacity>
                    </View>
                </ScrollView>
                </View>
            </View>
            <ReportContentModal
                visible={showReportModal}
                onClose={() => setShowReportModal(false)}
                targetType={isDirectChat ? "user" : "group"}
                targetUserId={isDirectChat ? userIdStr : undefined}
                targetConversationId={conversationIdStr || undefined}
                targetLabel={displayName}
            />

            {/* ── Group Invite QR Code Modal ── */}
            <Modal
                visible={showGroupQrModal}
                animationType="fade"
                transparent
                onRequestClose={() => setShowGroupQrModal(false)}
            >
                <View style={styles.qrBackdrop}>
                    <View style={styles.qrCard}>
                        <View style={styles.qrHeader}>
                            <Typo size={16} fontWeight="800" color={colors.neutral900} style={{ flex: 1 }} textProps={{ numberOfLines: 1 }}>
                                {displayName} · Invite QR
                            </Typo>
                            <TouchableOpacity onPress={() => setShowGroupQrModal(false)} style={styles.qrCloseBtn}>
                                <Icons.X size={18} color={colors.neutral600} weight="bold" />
                            </TouchableOpacity>
                        </View>

                        {loadingGroupQr && !groupInviteCode ? (
                            <View style={{ paddingVertical: verticalScale(40), alignItems: "center" }}>
                                <ActivityIndicator size="large" color={colors.primary} />
                            </View>
                        ) : groupInviteCode ? (
                            <>
                                <BydropQrSvg
                                    value={`bydrop://g/${groupInviteCode}`}
                                    size={200}
                                    isGroup={true}
                                />
                                <View style={styles.qrLinkPill}>
                                    <Typo size={12} fontWeight="700" color={colors.neutral700} textProps={{ numberOfLines: 1 }}>
                                        {`bydrop://g/${groupInviteCode}`}
                                    </Typo>
                                </View>

                                <View style={styles.qrActionsRow}>
                                    <TouchableOpacity
                                        style={styles.qrActionBtn}
                                        onPress={async () => {
                                            const link = `bydrop://g/${groupInviteCode}`;
                                            await Clipboard.setStringAsync(link);
                                            hapticTap("celebration");
                                            setCopiedGroupLink(true);
                                            setTimeout(() => setCopiedGroupLink(false), 1800);
                                        }}
                                        activeOpacity={0.8}
                                    >
                                        <Icons.Copy size={16} color={colors.neutral900} weight="bold" />
                                        <Typo size={12.5} fontWeight="700" color={colors.neutral900}>
                                            {copiedGroupLink ? "Copied ✓" : "Copy Link"}
                                        </Typo>
                                    </TouchableOpacity>

                                    <TouchableOpacity
                                        style={[styles.qrActionBtn, { backgroundColor: colors.primary }]}
                                        onPress={async () => {
                                            hapticTap("medium");
                                            const deep = `bydrop://g/${groupInviteCode}`;
                                            await Share.share({
                                                title: `Join ${displayName} on Bydrop`,
                                                message: `Join our Bydrop group "${displayName}": ${deep}`,
                                                url: deep,
                                            }).catch(() => {});
                                        }}
                                        activeOpacity={0.8}
                                    >
                                        <Icons.ShareNetwork size={16} color={colors.black} weight="bold" />
                                        <Typo size={12.5} fontWeight="800" color={colors.black}>
                                            Share
                                        </Typo>
                                    </TouchableOpacity>
                                </View>

                                {isGroupAdmin && (
                                    <TouchableOpacity
                                        style={styles.qrRegenBtn}
                                        onPress={() => {
                                            hapticTap("warning");
                                            BubblyAlert.alert(
                                                "Reset Group Invite?",
                                                "Previously shared QR codes and links will stop working immediately.",
                                                [
                                                    { text: "Cancel", style: "cancel" },
                                                    {
                                                        text: "Regenerate",
                                                        style: "destructive",
                                                        onPress: () => {
                                                            setLoadingGroupQr(true);
                                                            regenerateInvite({ conversationId: conversationIdStr });
                                                        },
                                                    },
                                                ]
                                            );
                                        }}
                                        activeOpacity={0.75}
                                    >
                                        <Icons.ArrowsClockwise size={15} color={colors.rose} weight="bold" />
                                        <Typo size={12.5} fontWeight="700" color={colors.rose}>
                                            Regenerate Invite
                                        </Typo>
                                    </TouchableOpacity>
                                )}
                            </>
                        ) : (
                            <Typo size={13} color={colors.neutral500} style={{ textAlign: "center", paddingVertical: 20 }}>
                                Invite link unavailable offline.
                            </Typo>
                        )}
                    </View>
                </View>
            </Modal>
        </ScreenWrapper>
    );
};

export default ContactProfileScreen;

const styles = StyleSheet.create({
    container: {
        flex: 1,
    },
    topBar: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        paddingHorizontal: spacingX._15,
        paddingTop: spacingY._10,
        paddingBottom: spacingY._15,
    },
    iconBtn: {
        padding: spacingY._7,
    },
    sheet: {
        flex: 1,
        backgroundColor: colors.white,
        borderTopLeftRadius: radius._40,
        borderTopRightRadius: radius._40,
        borderCurve: "continuous",
        overflow: "hidden",
    },
    scrollContent: {
        paddingTop: spacingY._25,
        paddingHorizontal: spacingX._20,
        paddingBottom: verticalScale(40),
        gap: spacingY._15,
        flexGrow: 1,
    },
    heroSection: {
        alignItems: "center",
        gap: spacingY._7,
        marginBottom: spacingY._10,
    },
    avatarWrap: {
        position: "relative",
        shadowColor: colors.black,
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.12,
        shadowRadius: 10,
        elevation: 6,
    },
    onlineBadge: {
        position: "absolute",
        bottom: 4,
        right: 4,
        width: verticalScale(18),
        height: verticalScale(18),
        borderRadius: radius.full,
        backgroundColor: colors.emerald,
        borderWidth: 3,
        borderColor: colors.white,
    },
    nameText: {
        marginTop: spacingY._5,
        textAlign: "center",
    },
    actionDock: {
        flexDirection: "row",
        flexWrap: "wrap",
        alignItems: "center",
        justifyContent: "space-around",
        backgroundColor: colors.white,
        borderRadius: radius._20,
        paddingVertical: spacingY._12,
        paddingHorizontal: spacingX._8,
        gap: scale(8),
        borderWidth: 1,
        borderColor: colors.cardBorderSubtle,
        marginBottom: spacingY._5,
        shadowColor: colors.black,
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.05,
        shadowRadius: 6,
        elevation: 2,
    },
    actionItem: {
        alignItems: "center",
        gap: spacingY._5,
        minWidth: scale(52),
    },
    actionCircle: {
        width: verticalScale(46),
        height: verticalScale(46),
        borderRadius: radius.full,
        backgroundColor: colors.primaryLight,
        alignItems: "center",
        justifyContent: "center",
    },
    actionCircleActive: {
        backgroundColor: colors.primaryDark,
    },
    card: {
        backgroundColor: colors.white,
        borderRadius: radius._20,
        padding: spacingX._15,
        borderWidth: 1,
        borderColor: colors.cardBorderSubtle,
        gap: spacingY._10,
        shadowColor: colors.black,
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.04,
        shadowRadius: 5,
        elevation: 1,
    },
    cardHeader: {
        letterSpacing: 0.5,
    },
    cardRow: {
        flexDirection: "row",
        alignItems: "flex-start",
        gap: spacingX._12,
    },
    toolRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: spacingX._12,
        paddingVertical: spacingY._8,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: colors.neutral200,
    },
    dangerRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: spacingX._12,
        paddingVertical: spacingY._5,
    },
    qrBackdrop: {
        flex: 1,
        backgroundColor: "rgba(0,0,0,0.6)",
        alignItems: "center",
        justifyContent: "center",
        padding: spacingX._20,
    },
    qrCard: {
        width: "100%",
        maxWidth: scale(340),
        backgroundColor: colors.white,
        borderRadius: radius._24,
        padding: spacingX._20,
        alignItems: "center",
        gap: spacingY._12,
    },
    qrHeader: {
        width: "100%",
        flexDirection: "row",
        alignItems: "center",
        gap: scale(8),
    },
    qrCloseBtn: {
        width: scale(32),
        height: scale(32),
        borderRadius: radius.full,
        backgroundColor: colors.neutral100,
        alignItems: "center",
        justifyContent: "center",
    },
    qrLinkPill: {
        backgroundColor: colors.neutral100,
        paddingHorizontal: scale(12),
        paddingVertical: verticalScale(6),
        borderRadius: radius.full,
        borderWidth: 1,
        borderColor: colors.neutral200,
        maxWidth: "100%",
    },
    qrActionsRow: {
        flexDirection: "row",
        gap: scale(10),
        width: "100%",
    },
    qrActionBtn: {
        flex: 1,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: scale(6),
        backgroundColor: colors.neutral100,
        borderRadius: radius.full,
        paddingVertical: verticalScale(10),
    },
    qrRegenBtn: {
        flexDirection: "row",
        alignItems: "center",
        gap: scale(6),
        paddingVertical: verticalScale(6),
    },
});
