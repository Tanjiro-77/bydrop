import React, { useState, useEffect, useRef } from "react";
import {
    View,
    StyleSheet,
    TouchableOpacity,
    Share,
    TextInput,
    Dimensions,
    Platform,
    ScrollView,
    KeyboardAvoidingView,
    Modal,
    ActivityIndicator,
} from "react-native";
import { BubblyAlert } from "../../components/BubblyAlert";
import { useLocalSearchParams, useRouter } from "expo-router";
import * as Clipboard from "expo-clipboard";
import Animated, {
    useSharedValue,
    useAnimatedStyle,
    withRepeat,
    withTiming,
    FadeInDown,
    FadeInUp,
} from "react-native-reanimated";
import * as Icons from "phosphor-react-native";
import ScreenWrapper from "../../components/ScreenWrapper";
import Typo from "../../components/Typo";
import BackButton from "../../components/BackButton";
import Avatar from "../../components/Avatar";
import { BydropQrSvg } from "../../components/BydropQrSvg";
import { colors, radius, spacingX, spacingY } from "../../constants/theme";
import { scale, verticalScale } from "../../utils/styling";
import { hapticTap } from "../../utils/haptics";
import { useAuth } from "../../contexts/authContext";
import { joinByInvite, newConversation, isSocketConnected } from "../../socket/socketEvents";
import { parseBydropQrPayload } from "../../utils/deepLink";

const { width: SCREEN_WIDTH } = Dimensions.get("window");
const QR_SIZE = Math.min(SCREEN_WIDTH - scale(90), scale(240));

const QR_ACCENTS = [
    { id: "ink", label: "Classic Ink", color: colors.neutral900 },
    { id: "amber", label: "Honey Gold", color: "#b45309" },
    { id: "royal", label: "Royal Iris", color: "#6d28d9" },
    { id: "ocean", label: "Ocean Blue", color: "#0369a1" },
];

export default function QRCodeScreen() {
    const router = useRouter();
    const { inviteUserId, inviteGroupCode } = useLocalSearchParams<{
        inviteUserId?: string;
        inviteGroupCode?: string;
    }>();
    const { user: currentUser } = useAuth();
    const [activeTab, setActiveTab] = useState<0 | 1>(() => (inviteUserId || inviteGroupCode ? 1 : 0)); // 0 = My Code, 1 = Scan
    const [copiedToast, setCopiedToast] = useState(false);
    const [manualIdInput, setManualIdInput] = useState("");
    const [qrColor, setQrColor] = useState(colors.neutral900);
    const [pendingGroupCode, setPendingGroupCode] = useState<string | null>(null);
    const [joiningGroup, setJoiningGroup] = useState(false);

    const userId = currentUser?.id || "bydrop_user";
    const inviteLink = `https://bydropp.vercel.app/u/${userId}`;

    useEffect(() => {
        if (typeof inviteGroupCode === "string" && inviteGroupCode.trim()) {
            const checked = parseBydropQrPayload(`bydrop://g/${inviteGroupCode.trim()}`);
            if (checked.valid && checked.kind === "group") {
                setActiveTab(1);
                setManualIdInput(`bydrop://g/${checked.inviteCode}`);
                setPendingGroupCode(checked.inviteCode);
            }
        } else if (typeof inviteUserId === "string" && inviteUserId.trim()) {
            const checked = parseBydropQrPayload(`bydrop://u/${inviteUserId.trim()}`);
            if (checked.valid && checked.kind === "user") {
                setActiveTab(1);
                setManualIdInput(`https://bydropp.vercel.app/u/${checked.userId}`);
            }
        }
    }, [inviteGroupCode, inviteUserId]);

    // Animated scanner laser
    const laserY = useSharedValue(0);
    useEffect(() => {
        laserY.value = withRepeat(
            withTiming(QR_SIZE - 10, { duration: 2200 }),
            -1,
            true
        );
    }, [laserY]);

    const laserAnimatedStyle = useAnimatedStyle(() => ({
        transform: [{ translateY: laserY.value }],
    }));

    const toastTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
    useEffect(() => {
        return () => {
            if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
        };
    }, []);

    const handleCopyLink = async () => {
        try {
            await Clipboard.setStringAsync(inviteLink);
            hapticTap("celebration");
            setCopiedToast(true);
            if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
            toastTimerRef.current = setTimeout(() => setCopiedToast(false), 2000);
        } catch (_) {}
    };

    const handleShare = async () => {
        hapticTap("medium");
        try {
            await Share.share({
                title: "Connect with me on Bydrop!",
                message: `Hey! Let's chat on Bydrop. Add me or scan my QR code: ${inviteLink}`,
                url: inviteLink,
            });
        } catch (_) {}
    };

    const handlePasteId = async () => {
        hapticTap("medium");
        try {
            const text = await Clipboard.getStringAsync();
            if (text) setManualIdInput(text.trim());
        } catch (_) {}
    };

    const pendingNewConvRef = useRef<((res: any) => void) | null>(null);
    const pendingJoinGroupRef = useRef<((res: any) => void) | null>(null);

    useEffect(() => {
        return () => {
            if (pendingNewConvRef.current) {
                newConversation(pendingNewConvRef.current, true);
                pendingNewConvRef.current = null;
            }
            if (pendingJoinGroupRef.current) {
                joinByInvite(pendingJoinGroupRef.current, true);
                pendingJoinGroupRef.current = null;
            }
        };
    }, []);

    const confirmJoinGroup = () => {
        if (!pendingGroupCode || joiningGroup) return;
        if (!isSocketConnected()) {
            hapticTap("error");
            BubblyAlert.alert("Offline", "Connect to the internet to join this group.");
            return;
        }
        setJoiningGroup(true);
        const onJoined = (res: any) => {
            joinByInvite(onJoined, true);
            pendingJoinGroupRef.current = null;
            setJoiningGroup(false);
            if (res?.success && (res.data?._id || res.data?.conversationId)) {
                setPendingGroupCode(null);
                hapticTap("celebration");
                const convId = String(res.data._id || res.data.conversationId);
                if (res.data.alreadyMember) {
                    router.replace({
                        pathname: "/(main)/conversation",
                        params: {
                            id: convId,
                            name: res.data.name || "Group",
                            avatar: res.data.avatar || "",
                            type: "group",
                            participants: JSON.stringify(res.data.participants || []),
                        },
                    });
                    return;
                }
                router.replace({
                    pathname: "/(main)/conversation",
                    params: {
                        id: convId,
                        name: res.data.name || "Group",
                        avatar: res.data.avatar || "",
                        type: "group",
                        participants: JSON.stringify(res.data.participants || []),
                    },
                });
            } else {
                hapticTap("error");
                BubblyAlert.alert("Invite Invalid", res?.msg || "Unable to join this group.");
            }
        };
        if (pendingJoinGroupRef.current) {
            joinByInvite(pendingJoinGroupRef.current, true);
        }
        pendingJoinGroupRef.current = onJoined;
        joinByInvite(onJoined);
        joinByInvite({ inviteCode: pendingGroupCode });
    };

    const handleConnectManual = () => {
        const parsed = parseBydropQrPayload(manualIdInput);
        if (!parsed.valid) {
            hapticTap("error");
            BubblyAlert.alert("Invalid QR / ID", parsed.reason);
            return;
        }
        if (parsed.kind === "group") {
            hapticTap("medium");
            setPendingGroupCode(parsed.inviteCode);
            return;
        }
        const targetId = parsed.userId;

        if (currentUser?.id) {
            if (!isSocketConnected()) {
                hapticTap("error");
                BubblyAlert.alert("Offline", "Connect to the internet to start a chat via QR ID.");
                return;
            }
            if (targetId === currentUser.id) {
                hapticTap("warning");
                BubblyAlert.alert("That's You", "You cannot start a chat with your own QR ID.");
                return;
            }
            hapticTap("heavy");
            const onRes = (res: any) => {
                newConversation(onRes, true);
                pendingNewConvRef.current = null;
                if (res?.success && res.data?._id) {
                    router.replace({
                        pathname: "/(main)/conversation",
                        params: {
                            id: res.data._id,
                            name: res.data.name,
                            avatar: res.data.avatar,
                            type: res.data.type,
                            participants: JSON.stringify(res.data.participants),
                        },
                    });
                } else {
                    BubblyAlert.alert("User Not Found", res?.msg || "Could not connect with that ID.");
                }
            };
            if (pendingNewConvRef.current) {
                newConversation(pendingNewConvRef.current, true);
            }
            pendingNewConvRef.current = onRes;
            newConversation(onRes);
            newConversation({ type: "direct", participants: [currentUser.id, targetId] });
            return;
        }

        router.push({
            pathname: "/(main)/newConversationModal",
            params: { isGroup: 0 },
        });
    };

    return (
        <ScreenWrapper showPattern bgOpacity={0.4}>
            <KeyboardAvoidingView
                style={styles.container}
                behavior="padding"
            >
                {/* Header */}
                <View style={styles.header}>
                    <BackButton />
                    <Typo size={17} fontWeight="700" color={colors.white} style={{ flex: 1, textAlign: "center" }} textProps={{ numberOfLines: 1 }}>
                        Bydrop QR Code
                    </Typo>
                    <TouchableOpacity
                        onPress={handleShare}
                        style={styles.headerShareBtn}
                        activeOpacity={0.7}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    >
                        <Icons.ShareNetwork size={20} color={colors.white} weight="bold" />
                    </TouchableOpacity>
                </View>

                {/* Segmented Switch */}
                <View style={styles.segmentedRow}>
                    <TouchableOpacity
                        style={[styles.segmentBtn, activeTab === 0 && styles.segmentBtnActive]}
                        onPress={() => { hapticTap("medium"); setActiveTab(0); }}
                        activeOpacity={0.8}
                    >
                        <Icons.QrCode
                            size={16}
                            color={activeTab === 0 ? colors.neutral900 : colors.white}
                            weight={activeTab === 0 ? "fill" : "regular"}
                        />
                        <Typo
                            size={13}
                            fontWeight={activeTab === 0 ? "700" : "500"}
                            color={activeTab === 0 ? colors.neutral900 : colors.white}
                        >
                            My QR Code
                        </Typo>
                    </TouchableOpacity>

                    <TouchableOpacity
                        style={[styles.segmentBtn, activeTab === 1 && styles.segmentBtnActive]}
                        onPress={() => { hapticTap("medium"); setActiveTab(1); }}
                        activeOpacity={0.8}
                    >
                        <Icons.Scan
                            size={16}
                            color={activeTab === 1 ? colors.neutral900 : colors.white}
                            weight={activeTab === 1 ? "fill" : "regular"}
                        />
                        <Typo
                            size={13}
                            fontWeight={activeTab === 1 ? "700" : "500"}
                            color={activeTab === 1 ? colors.neutral900 : colors.white}
                        >
                            Scan Code
                        </Typo>
                    </TouchableOpacity>
                </View>

                <ScrollView
                    contentContainerStyle={styles.scrollContent}
                    showsVerticalScrollIndicator={false}
                    keyboardShouldPersistTaps="handled"
                >
                    {activeTab === 0 ? (
                        /* ── TAB 1: MY QR CODE ── */
                        <Animated.View
                            entering={FadeInDown.duration(240)}
                            style={styles.card}
                        >
                            {/* Profile Info */}
                            <View style={styles.cardHeader}>
                                <View style={styles.avatarGlow}>
                                    <Avatar uri={currentUser?.avatar || null} size={64} />
                                    <View style={styles.bydropBadge}>
                                        <Icons.Sparkle size={10} color={colors.black} weight="fill" />
                                    </View>
                                </View>
                                <Typo size={18} fontWeight="800" color={colors.neutral900} style={{ marginTop: verticalScale(8) }}>
                                    {currentUser?.name || "Bydrop User"}
                                </Typo>
                                <Typo size={12.5} color={colors.neutral500} style={{ marginTop: verticalScale(2) }}>
                                    {currentUser?.email || "Scan to connect instantly"}
                                </Typo>
                            </View>

                            {/* QR Matrix SVG Card */}
                            <BydropQrSvg value={inviteLink} size={QR_SIZE} color={qrColor} />

                            {/* QR Color Personalizer */}
                            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, marginTop: verticalScale(12) }}>
                                {QR_ACCENTS.map((sw) => {
                                    const active = qrColor === sw.color;
                                    return (
                                        <TouchableOpacity
                                            key={sw.id}
                                            onPress={() => {
                                                hapticTap("medium");
                                                setQrColor(sw.color);
                                            }}
                                            style={{
                                                width: scale(26),
                                                height: scale(26),
                                                borderRadius: radius.full,
                                                backgroundColor: sw.color,
                                                borderWidth: active ? 2.5 : 1,
                                                borderColor: active ? colors.primary : colors.neutral200,
                                                transform: [{ scale: active ? 1.12 : 1 }],
                                            }}
                                        />
                                    );
                                })}
                            </View>

                            <Typo size={12} color={colors.neutral400} style={styles.hintText}>
                                Your QR code is private. When scanned, people can start a high-speed encrypted chat with you.
                            </Typo>

                            {/* Action Buttons */}
                            <View style={styles.buttonStack}>
                                <TouchableOpacity
                                    style={styles.primaryBtn}
                                    onPress={handleShare}
                                    activeOpacity={0.8}
                                >
                                    <Icons.ShareNetwork size={18} color={colors.black} weight="bold" />
                                    <Typo size={14} fontWeight="700" color={colors.black}>
                                        Share QR Code
                                    </Typo>
                                </TouchableOpacity>

                                <TouchableOpacity
                                    style={styles.secondaryBtn}
                                    onPress={handleCopyLink}
                                    activeOpacity={0.7}
                                >
                                    <Icons.Copy size={18} color={colors.neutral700} weight="bold" />
                                    <Typo size={14} fontWeight="600" color={colors.neutral800}>
                                        {copiedToast ? "Link Copied! ✓" : "Copy Profile Link"}
                                    </Typo>
                                </TouchableOpacity>
                            </View>
                        </Animated.View>
                    ) : (
                        /* ── TAB 2: SCAN QR CODE ── */
                        <Animated.View
                            entering={FadeInUp.duration(240)}
                            style={styles.card}
                        >
                            <Typo size={16} fontWeight="700" color={colors.neutral900} style={{ textAlign: "center" }}>
                                Paste Contact or Group Invite
                            </Typo>
                            <Typo size={12.5} color={colors.neutral500} style={{ textAlign: "center", marginTop: 4, marginBottom: verticalScale(16) }}>
                                Paste a Bydrop invite link or ID below (live camera scanning requires a camera build)
                            </Typo>

                            {/* Viewfinder Frame */}
                            <View style={styles.viewfinder}>
                                {/* Corner brackets */}
                                <View style={[styles.corner, styles.cornerTL]} />
                                <View style={[styles.corner, styles.cornerTR]} />
                                <View style={[styles.corner, styles.cornerBL]} />
                                <View style={[styles.corner, styles.cornerBR]} />

                                {/* Animated Laser line */}
                                <Animated.View style={[styles.laserBeam, laserAnimatedStyle]} />

                                <View style={styles.viewfinderCenter}>
                                    <Icons.QrCode size={40} color="rgba(0,0,0,0.15)" weight="regular" />
                                </View>
                            </View>

                            <Typo size={12} color={colors.neutral400} style={styles.hintText}>
                                Or paste a Bydrop User ID or Group Invite link:
                            </Typo>

                            {/* Manual ID Input */}
                            <View style={styles.manualInputRow}>
                                <TextInput
                                    style={styles.manualInput}
                                    placeholder="Paste or type Bydrop ID..."
                                    placeholderTextColor={colors.neutral400}
                                    value={manualIdInput}
                                    onChangeText={setManualIdInput}
                                    autoCapitalize="none"
                                />
                                <TouchableOpacity
                                    style={styles.pasteBtn}
                                    onPress={handlePasteId}
                                    activeOpacity={0.7}
                                >
                                    <Typo size={11} fontWeight="700" color={colors.primaryDark}>
                                        PASTE
                                    </Typo>
                                </TouchableOpacity>
                            </View>

                            <TouchableOpacity
                                style={styles.primaryBtn}
                                onPress={handleConnectManual}
                                activeOpacity={0.8}
                            >
                                <Icons.ChatCircleDots size={18} color={colors.black} weight="bold" />
                                <Typo size={14} fontWeight="700" color={colors.black}>
                                    Start Chatting
                                </Typo>
                            </TouchableOpacity>
                        </Animated.View>
                    )}
                </ScrollView>
            </KeyboardAvoidingView>

            {/* ── Join Group Invite Confirmation Modal ── */}
            <Modal
                visible={!!pendingGroupCode}
                transparent
                animationType="fade"
                onRequestClose={() => !joiningGroup && setPendingGroupCode(null)}
            >
                <View style={styles.joinModalBackdrop}>
                    <View style={styles.joinModalCard}>
                        <View style={styles.joinModalIcon}>
                            <Icons.UsersThree size={28} color={colors.primaryDark} weight="fill" />
                        </View>
                        <Typo size={17} fontWeight="800" color={colors.neutral900} style={{ textAlign: "center" }}>
                            Join Group via Invite?
                        </Typo>
                        <Typo size={12.5} color={colors.neutral500} style={{ textAlign: "center" }}>
                            You are about to join a Bydrop group using verified invite code:
                        </Typo>
                        <View style={styles.joinCodeBadge}>
                            <Typo size={12.5} fontWeight="800" color={colors.neutral800}>
                                {pendingGroupCode ? `bydrop://g/${pendingGroupCode}` : ""}
                            </Typo>
                        </View>
                        <View style={{ flexDirection: "row", gap: scale(10), width: "100%", marginTop: verticalScale(4) }}>
                            <TouchableOpacity
                                style={[styles.secondaryBtn, { flex: 1, height: verticalScale(44) }]}
                                onPress={() => setPendingGroupCode(null)}
                                disabled={joiningGroup}
                            >
                                <Typo size={13.5} fontWeight="700" color={colors.neutral700}>Cancel</Typo>
                            </TouchableOpacity>
                            <TouchableOpacity
                                style={[styles.primaryBtn, { flex: 1, height: verticalScale(44) }]}
                                onPress={confirmJoinGroup}
                                disabled={joiningGroup}
                            >
                                {joiningGroup ? (
                                    <ActivityIndicator size="small" color={colors.black} />
                                ) : (
                                    <Typo size={13.5} fontWeight="800" color={colors.black}>Join Group</Typo>
                                )}
                            </TouchableOpacity>
                        </View>
                    </View>
                </View>
            </Modal>
        </ScreenWrapper>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
    },
    header: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        paddingHorizontal: spacingX._20,
        paddingTop: Platform.OS === "android" ? verticalScale(8) : verticalScale(4),
        paddingBottom: verticalScale(12),
    },
    headerShareBtn: {
        width: verticalScale(38),
        height: verticalScale(38),
        borderRadius: radius.full,
        backgroundColor: "rgba(255, 255, 255, 0.18)",
        alignItems: "center",
        justifyContent: "center",
    },
    segmentedRow: {
        flexDirection: "row",
        marginHorizontal: spacingX._20,
        backgroundColor: "rgba(255, 255, 255, 0.2)",
        borderRadius: radius.full,
        padding: 4,
        marginBottom: verticalScale(14),
    },
    segmentBtn: {
        flex: 1,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: scale(6),
        paddingVertical: verticalScale(8),
        borderRadius: radius.full,
    },
    segmentBtnActive: {
        backgroundColor: colors.white,
        shadowColor: colors.black,
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.1,
        shadowRadius: 4,
        elevation: 2,
    },
    scrollContent: {
        paddingHorizontal: spacingX._20,
        paddingBottom: verticalScale(40),
    },
    card: {
        backgroundColor: colors.white,
        borderRadius: radius._24,
        padding: spacingX._20,
        alignItems: "center",
        shadowColor: colors.black,
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.12,
        shadowRadius: 16,
        elevation: 5,
    },
    cardHeader: {
        alignItems: "center",
        marginBottom: verticalScale(16),
    },
    avatarGlow: {
        position: "relative",
        padding: 3,
        borderRadius: radius.full,
        borderWidth: 2.5,
        borderColor: colors.primary,
    },
    bydropBadge: {
        position: "absolute",
        bottom: 2,
        right: 2,
        width: scale(18),
        height: scale(18),
        borderRadius: radius.full,
        backgroundColor: colors.primary,
        alignItems: "center",
        justifyContent: "center",
        borderWidth: 2,
        borderColor: colors.white,
    },
    qrWrapper: {
        padding: scale(14),
        backgroundColor: colors.neutral50,
        borderRadius: radius._20,
        borderWidth: 1,
        borderColor: colors.neutral200,
        alignItems: "center",
        justifyContent: "center",
        position: "relative",
    },
    centerLogo: {
        position: "absolute",
        width: scale(42),
        height: scale(42),
        borderRadius: radius.full,
        backgroundColor: colors.primary,
        alignItems: "center",
        justifyContent: "center",
        borderWidth: 3,
        borderColor: colors.white,
        shadowColor: colors.primaryDark,
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.25,
        shadowRadius: 4,
        elevation: 4,
    },
    hintText: {
        textAlign: "center",
        marginTop: verticalScale(14),
        marginBottom: verticalScale(16),
        paddingHorizontal: scale(10),
        lineHeight: scale(18),
    },
    buttonStack: {
        width: "100%",
        gap: verticalScale(10),
    },
    primaryBtn: {
        backgroundColor: colors.primary,
        borderRadius: radius.full,
        height: verticalScale(48),
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: scale(8),
        width: "100%",
        shadowColor: colors.primaryDark,
        shadowOffset: { width: 0, height: 3 },
        shadowOpacity: 0.25,
        shadowRadius: 6,
        elevation: 3,
    },
    secondaryBtn: {
        backgroundColor: colors.neutral100,
        borderRadius: radius.full,
        height: verticalScale(48),
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: scale(8),
        width: "100%",
        borderWidth: 1,
        borderColor: colors.neutral200,
    },

    // Viewfinder
    viewfinder: {
        width: QR_SIZE,
        height: QR_SIZE,
        borderRadius: radius._20,
        backgroundColor: colors.neutral100,
        position: "relative",
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
    },
    viewfinderCenter: {
        opacity: 0.7,
    },
    corner: {
        position: "absolute",
        width: scale(24),
        height: scale(24),
        borderColor: colors.primaryDark,
    },
    cornerTL: { top: 10, left: 10, borderTopWidth: 3.5, borderLeftWidth: 3.5, borderTopLeftRadius: 6 },
    cornerTR: { top: 10, right: 10, borderTopWidth: 3.5, borderRightWidth: 3.5, borderTopRightRadius: 6 },
    cornerBL: { bottom: 10, left: 10, borderBottomWidth: 3.5, borderLeftWidth: 3.5, borderBottomLeftRadius: 6 },
    cornerBR: { bottom: 10, right: 10, borderBottomWidth: 3.5, borderRightWidth: 3.5, borderBottomRightRadius: 6 },
    laserBeam: {
        position: "absolute",
        left: 10,
        right: 10,
        top: 0,
        height: 2.5,
        backgroundColor: colors.primary,
        shadowColor: colors.primary,
        shadowOffset: { width: 0, height: 0 },
        shadowOpacity: 0.8,
        shadowRadius: 5,
        elevation: 3,
    },
    manualInputRow: {
        flexDirection: "row",
        alignItems: "center",
        backgroundColor: colors.neutral100,
        borderRadius: radius.full,
        paddingHorizontal: spacingX._15,
        height: verticalScale(46),
        width: "100%",
        marginBottom: verticalScale(14),
        borderWidth: 1,
        borderColor: colors.neutral200,
    },
    manualInput: {
        flex: 1,
        fontSize: scale(13.5),
        color: colors.neutral900,
    },
    pasteBtn: {
        backgroundColor: colors.primaryLight,
        paddingHorizontal: scale(10),
        paddingVertical: verticalScale(4),
        borderRadius: radius.full,
    },
    joinModalBackdrop: {
        flex: 1,
        backgroundColor: "rgba(0,0,0,0.6)",
        alignItems: "center",
        justifyContent: "center",
        padding: spacingX._20,
    },
    joinModalCard: {
        width: "100%",
        maxWidth: scale(330),
        backgroundColor: colors.white,
        borderRadius: radius._24,
        padding: spacingX._20,
        alignItems: "center",
        gap: spacingY._10,
    },
    joinModalIcon: {
        width: scale(56),
        height: scale(56),
        borderRadius: radius.full,
        backgroundColor: colors.primaryLight,
        alignItems: "center",
        justifyContent: "center",
    },
    joinCodeBadge: {
        backgroundColor: colors.neutral100,
        borderWidth: 1,
        borderColor: colors.neutral200,
        borderRadius: radius.full,
        paddingHorizontal: scale(14),
        paddingVertical: verticalScale(6),
    },
});