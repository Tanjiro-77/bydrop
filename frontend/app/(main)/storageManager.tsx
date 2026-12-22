import React, { useState, useEffect, useCallback } from "react";
import {
    View,
    ScrollView,
    StyleSheet,
    TouchableOpacity,
    Switch,
    Platform,
    ActivityIndicator,
} from "react-native";
import { BubblyAlert } from "../../components/BubblyAlert";
import { useFocusEffect } from "expo-router";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Icons from "phosphor-react-native";
import { hapticTap } from "../../utils/haptics";
import { useAuth } from "../../contexts/authContext";
import { persistPreferencesPatch } from "../../services/preferencesService";
import {
    bytesToMbNumber,
    clearRealAppCache,
    computeRealStorageBreakdown,
    DEFAULT_NETWORK_USAGE,
    formatBytesCompact,
    getNetworkUsageStats,
    NetworkUsageStats,
    RealStorageBreakdown,
    resetNetworkUsageStats,
} from "../../utils/storageMetrics";
import ScreenWrapper from "../../components/ScreenWrapper";
import Typo from "../../components/Typo";
import BackButton from "../../components/BackButton";
import { colors, radius, spacingX, spacingY } from "../../constants/theme";
import { scale, verticalScale } from "../../utils/styling";

const STORAGE_PREFS_KEY = "@bydrop_storage_prefs";

interface StoragePreferences {
    mobilePhotos: boolean;
    mobileAudio: boolean;
    mobileDocs: boolean;
    wifiPhotos: boolean;
    wifiAudio: boolean;
    wifiDocs: boolean;
    lowDataCalls: boolean;
}

const defaultPrefs: StoragePreferences = {
    mobilePhotos: true,
    mobileAudio: true,
    mobileDocs: false,
    wifiPhotos: true,
    wifiAudio: true,
    wifiDocs: true,
    lowDataCalls: false,
};

export default function StorageManagerScreen() {
    const { user } = useAuth();

    const [prefs, setPrefs] = useState<StoragePreferences>(defaultPrefs);
    const [clearingCache, setClearingCache] = useState(false);
    const [cacheCleared, setCacheCleared] = useState(false);
    const [storageMetrics, setStorageMetrics] = useState<RealStorageBreakdown>({
        photosBytes: 0,
        audioBytes: 0,
        docsBytes: 0,
        cacheBytes: 0,
        totalBytes: 0,
        localKeysCount: 0,
        clearableKeysCount: 0,
        stickerCountBytes: 0,
    });
    const [netStats, setNetStats] = useState<NetworkUsageStats>(DEFAULT_NETWORK_USAGE);

    const scanStorageMetrics = useCallback(async () => {
        try {
            const [breakdown, usage] = await Promise.all([
                computeRealStorageBreakdown(),
                getNetworkUsageStats(),
            ]);
            setStorageMetrics(breakdown);
            setNetStats(usage);
            if (breakdown.cacheBytes > 0) {
                setCacheCleared(false);
            }
        } catch {}
    }, []);

    useEffect(() => {
        (async () => {
            try {
                const stored = await AsyncStorage.getItem(STORAGE_PREFS_KEY);
                if (stored) {
                    setPrefs(JSON.parse(stored));
                }
            } catch (_) {}
        })();
    }, []);

    useFocusEffect(
        useCallback(() => {
            scanStorageMetrics();
        }, [scanStorageMetrics])
    );

    const updatePref = useCallback(async (key: keyof StoragePreferences, val: boolean) => {
        hapticTap("medium");
        const next = { ...prefs, [key]: val };
        setPrefs(next);
        try {
            await persistPreferencesPatch(
                { storagePrefs: next as unknown as Record<string, boolean> },
                { userId: user?.id }
            );
        } catch {
            AsyncStorage.setItem(STORAGE_PREFS_KEY, JSON.stringify(next)).catch(() => {});
        }
    }, [prefs, user?.id]);

    const totalStorageMbText = bytesToMbNumber(storageMetrics.totalBytes).toFixed(2);
    const totalCompactText = formatBytesCompact(storageMetrics.totalBytes);

    const handleClearCache = async () => {
        hapticTap("warning");

        BubblyAlert.alert(
            "Clear App Cache",
            `This removes ${formatBytesCompact(storageMetrics.cacheBytes)} of temporary chat/image caches (${storageMetrics.clearableKeysCount} cache keys). Your SecureStore E2EE keys, drafts, stickers, and broadcast lists stay untouched.`,
            [
                { text: "Cancel", style: "cancel" },
                {
                    text: "Clear Now",
                    style: "destructive",
                    onPress: async () => {
                        setClearingCache(true);
                        try {
                            hapticTap("celebration");
                            const { freedBytes } = await clearRealAppCache();
                            await scanStorageMetrics();
                            setCacheCleared(true);
                            BubblyAlert.alert(
                                "Storage Cleaned ✨",
                                `Cleared temporary image & message caches (${formatBytesCompact(freedBytes)} freed).`
                            );
                        } catch (_) {
                            hapticTap("error");
                            BubblyAlert.alert("Error", "Could not clear cache at this time.");
                        } finally {
                            setClearingCache(false);
                        }
                    },
                },
            ]
        );
    };

    const handleResetStats = () => {
        hapticTap("warning");
        BubblyAlert.alert(
            "Reset Network Statistics",
            "Reset all tracked message, media, and call data counters to zero?",
            [
                { text: "Cancel", style: "cancel" },
                {
                    text: "Reset",
                    style: "destructive",
                    onPress: async () => {
                        hapticTap("heavy");
                        const zeroed = await resetNetworkUsageStats();
                        setNetStats(zeroed);
                        await scanStorageMetrics();
                        BubblyAlert.alert("Statistics Reset", "All network usage counters have been reset to zero.");
                    },
                },
            ]
        );
    };

    // Calculate percentage widths for distribution bar
    const totalNum = storageMetrics.totalBytes || 1;
    const pPhotos = storageMetrics.totalBytes > 0 ? (storageMetrics.photosBytes / totalNum) * 100 : 0;
    const pAudio = storageMetrics.totalBytes > 0 ? (storageMetrics.audioBytes / totalNum) * 100 : 0;
    const pDocs = storageMetrics.totalBytes > 0 ? (storageMetrics.docsBytes / totalNum) * 100 : 0;
    const pCache = storageMetrics.totalBytes > 0 ? (storageMetrics.cacheBytes / totalNum) * 100 : 0;

    return (
        <ScreenWrapper showPattern bgOpacity={0.4}>
            <View style={styles.container}>
                {/* Header */}
                <View style={styles.header}>
                    <BackButton />
                    <Typo size={17} fontWeight="700" color={colors.white}>
                        Storage & Data Usage
                    </Typo>
                    <View style={{ width: scale(36) }} />
                </View>

                <ScrollView
                    contentContainerStyle={styles.scrollContent}
                    showsVerticalScrollIndicator={false}
                >
                    {/* ── Storage Overview Card ── */}
                    <View style={styles.card}>
                        <View style={styles.cardTopRow}>
                            <View style={{ flex: 1, minWidth: 0 }}>
                                <Typo size={12} fontWeight="600" color={colors.neutral400} textProps={{ numberOfLines: 1 }}>
                                    LOCAL BYDROP STORAGE · {storageMetrics.localKeysCount} KEYS
                                </Typo>
                                <Typo size={28} fontWeight="800" color={colors.neutral900} style={{ marginTop: 2 }}>
                                    {totalCompactText} <Typo size={13} fontWeight="600" color={colors.neutral500}>({totalStorageMbText} MB)</Typo>
                                </Typo>
                            </View>
                            <TouchableOpacity
                                style={[styles.cleanBtn, cacheCleared && storageMetrics.cacheBytes === 0 && styles.cleanBtnDisabled]}
                                onPress={handleClearCache}
                                disabled={clearingCache}
                                activeOpacity={0.8}
                            >
                                {clearingCache ? (
                                    <ActivityIndicator size="small" color={colors.black} />
                                ) : (
                                    <>
                                        <Icons.Broom size={16} color={colors.black} weight="bold" />
                                        <Typo size={12.5} fontWeight="700" color={colors.black}>
                                            {cacheCleared && storageMetrics.cacheBytes === 0 ? "Cleaned ✓" : "Clean Cache"}
                                        </Typo>
                                    </>
                                )}
                            </TouchableOpacity>
                        </View>

                        {/* Multi-segment Progress Bar */}
                        <View style={styles.barContainer}>
                            <View style={[styles.barSegment, { width: `${pPhotos}%`, backgroundColor: colors.primary }]} />
                            <View style={[styles.barSegment, { width: `${pAudio}%`, backgroundColor: colors.sky || "#0284c7" }]} />
                            <View style={[styles.barSegment, { width: `${pDocs}%`, backgroundColor: "#16a34a" }]} />
                            <View style={[styles.barSegment, { width: `${pCache}%`, backgroundColor: "#a855f7" }]} />
                        </View>

                        {/* Breakdown Legend */}
                        <View style={styles.legendGrid}>
                            <View style={styles.legendItem}>
                                <View style={[styles.dot, { backgroundColor: colors.primary }]} />
                                <View style={{ flex: 1 }}>
                                    <Typo size={11} color={colors.neutral400} fontWeight="600">Media & Stickers</Typo>
                                    <Typo size={13.5} fontWeight="700" color={colors.neutral800}>{formatBytesCompact(storageMetrics.photosBytes)}</Typo>
                                </View>
                            </View>

                            <View style={styles.legendItem}>
                                <View style={[styles.dot, { backgroundColor: colors.sky || "#0284c7" }]} />
                                <View style={{ flex: 1 }}>
                                    <Typo size={11} color={colors.neutral400} fontWeight="600">Voice Cache</Typo>
                                    <Typo size={13.5} fontWeight="700" color={colors.neutral800}>{formatBytesCompact(storageMetrics.audioBytes)}</Typo>
                                </View>
                            </View>

                            <View style={styles.legendItem}>
                                <View style={[styles.dot, { backgroundColor: "#16a34a" }]} />
                                <View style={{ flex: 1 }}>
                                    <Typo size={11} color={colors.neutral400} fontWeight="600">Drafts & Data</Typo>
                                    <Typo size={13.5} fontWeight="700" color={colors.neutral800}>{formatBytesCompact(storageMetrics.docsBytes)}</Typo>
                                </View>
                            </View>

                            <View style={styles.legendItem}>
                                <View style={[styles.dot, { backgroundColor: "#a855f7" }]} />
                                <View style={{ flex: 1 }}>
                                    <Typo size={11} color={colors.neutral400} fontWeight="600">Temp Caches</Typo>
                                    <Typo size={13.5} fontWeight="700" color={colors.neutral800}>{formatBytesCompact(storageMetrics.cacheBytes)}</Typo>
                                </View>
                            </View>
                        </View>
                    </View>

                    {/* ── Network Data Statistics ── */}
                    <View style={styles.sectionHeader}>
                        <Icons.ArrowsDownUp size={16} color={colors.neutral400} weight="bold" />
                        <Typo size={12} fontWeight="700" color={colors.neutral400}>
                            NETWORK USAGE
                        </Typo>
                    </View>

                    <View style={styles.card}>
                        <View style={styles.statRow}>
                            <View style={styles.statIconWrap}>
                                <Icons.ChatCircleDots size={18} color={colors.primaryDark} weight="fill" />
                            </View>
                            <View style={{ flex: 1 }}>
                                <Typo size={14} fontWeight="600" color={colors.neutral800}>Messages</Typo>
                                <Typo size={11.5} color={colors.neutral400}>
                                    {netStats.messagesSent.toLocaleString()} sent · {netStats.messagesReceived.toLocaleString()} received
                                </Typo>
                            </View>
                            <Typo size={13.5} fontWeight="700" color={colors.neutral800}>{formatBytesCompact(netStats.messageBytes)}</Typo>
                        </View>

                        <View style={styles.divider} />

                        <View style={styles.statRow}>
                            <View style={[styles.statIconWrap, { backgroundColor: "#e0f2fe" }]}>
                                <Icons.Image size={18} color="#0284c7" weight="fill" />
                            </View>
                            <View style={{ flex: 1 }}>
                                <Typo size={14} fontWeight="600" color={colors.neutral800}>Media Sent & Received</Typo>
                                <Typo size={11.5} color={colors.neutral400}>Encrypted photos, stickers & audio notes</Typo>
                            </View>
                            <Typo size={13.5} fontWeight="700" color={colors.neutral800}>{formatBytesCompact(netStats.mediaBytes)}</Typo>
                        </View>

                        <View style={styles.divider} />

                        <View style={styles.statRow}>
                            <View style={[styles.statIconWrap, { backgroundColor: "#dcfce7" }]}>
                                <Icons.PhoneCall size={18} color="#16a34a" weight="fill" />
                            </View>
                            <View style={{ flex: 1 }}>
                                <Typo size={14} fontWeight="600" color={colors.neutral800}>Voice & Video Calls</Typo>
                                <Typo size={11.5} color={colors.neutral400}>Agora WebRTC real-time media</Typo>
                            </View>
                            <Typo size={13.5} fontWeight="700" color={colors.neutral800}>{formatBytesCompact(netStats.callBytes)}</Typo>
                        </View>

                        <TouchableOpacity
                            style={styles.resetBtn}
                            onPress={handleResetStats}
                            activeOpacity={0.7}
                        >
                            <Icons.ArrowCounterClockwise size={14} color={colors.rose} weight="bold" />
                            <Typo size={12.5} fontWeight="700" color={colors.rose}>
                                Reset Network Statistics
                            </Typo>
                        </TouchableOpacity>
                    </View>

                    {/* ── Auto-Download Preferences ── */}
                    <View style={styles.sectionHeader}>
                        <Icons.DownloadSimple size={16} color={colors.neutral400} weight="bold" />
                        <Typo size={12} fontWeight="700" color={colors.neutral400}>
                            MEDIA AUTO-DOWNLOAD
                        </Typo>
                    </View>

                    <View style={styles.card}>
                        <Typo size={13.5} fontWeight="700" color={colors.neutral800} style={{ marginBottom: verticalScale(10) }}>
                            When Using Cellular / Mobile Data
                        </Typo>

                        <View style={styles.toggleRow}>
                            <Typo size={13.5} color={colors.neutral700} style={{ flex: 1, marginRight: scale(10) }}>Photos & Images</Typo>
                            <Switch
                                value={prefs.mobilePhotos}
                                onValueChange={(v) => updatePref("mobilePhotos", v)}
                                trackColor={{ false: colors.neutral300, true: colors.primary }}
                                thumbColor={colors.white}
                            />
                        </View>

                        <View style={styles.toggleRow}>
                            <Typo size={13.5} color={colors.neutral700} style={{ flex: 1, marginRight: scale(10) }}>Voice Notes & Audio</Typo>
                            <Switch
                                value={prefs.mobileAudio}
                                onValueChange={(v) => updatePref("mobileAudio", v)}
                                trackColor={{ false: colors.neutral300, true: colors.primary }}
                                thumbColor={colors.white}
                            />
                        </View>

                        <View style={[styles.toggleRow, { borderBottomWidth: 0 }]}>
                            <Typo size={13.5} color={colors.neutral700} style={{ flex: 1, marginRight: scale(10) }}>Documents & Files</Typo>
                            <Switch
                                value={prefs.mobileDocs}
                                onValueChange={(v) => updatePref("mobileDocs", v)}
                                trackColor={{ false: colors.neutral300, true: colors.primary }}
                                thumbColor={colors.white}
                            />
                        </View>

                        <View style={[styles.divider, { marginVertical: verticalScale(10) }]} />

                        <Typo size={13.5} fontWeight="700" color={colors.neutral800} style={{ marginBottom: verticalScale(10) }}>
                            When Connected to Wi-Fi
                        </Typo>

                        <View style={styles.toggleRow}>
                            <Typo size={13.5} color={colors.neutral700} style={{ flex: 1, marginRight: scale(10) }}>Photos & Images</Typo>
                            <Switch
                                value={prefs.wifiPhotos}
                                onValueChange={(v) => updatePref("wifiPhotos", v)}
                                trackColor={{ false: colors.neutral300, true: colors.primary }}
                                thumbColor={colors.white}
                            />
                        </View>

                        <View style={styles.toggleRow}>
                            <Typo size={13.5} color={colors.neutral700} style={{ flex: 1, marginRight: scale(10) }}>Voice Notes & Audio</Typo>
                            <Switch
                                value={prefs.wifiAudio}
                                onValueChange={(v) => updatePref("wifiAudio", v)}
                                trackColor={{ false: colors.neutral300, true: colors.primary }}
                                thumbColor={colors.white}
                            />
                        </View>

                        <View style={[styles.toggleRow, { borderBottomWidth: 0 }]}>
                            <Typo size={13.5} color={colors.neutral700} style={{ flex: 1, marginRight: scale(10) }}>Documents & Files</Typo>
                            <Switch
                                value={prefs.wifiDocs}
                                onValueChange={(v) => updatePref("wifiDocs", v)}
                                trackColor={{ false: colors.neutral300, true: colors.primary }}
                                thumbColor={colors.white}
                            />
                        </View>
                    </View>

                    {/* ── Call Data Saving ── */}
                    <View style={styles.sectionHeader}>
                        <Icons.Lightning size={16} color={colors.neutral400} weight="bold" />
                        <Typo size={12} fontWeight="700" color={colors.neutral400}>
                            DATA SAVER
                        </Typo>
                    </View>

                    <View style={styles.card}>
                        <View style={[styles.toggleRow, { borderBottomWidth: 0 }]}>
                            <View style={{ flex: 1, marginRight: scale(10) }}>
                                <Typo size={14} fontWeight="600" color={colors.neutral800}>
                                    Low Data Usage for Calls
                                </Typo>
                                <Typo size={11.5} color={colors.neutral400} style={{ marginTop: 2 }}>
                                    Optimizes Agora audio/video bitrates to reduce mobile data usage by up to 50%.
                                </Typo>
                            </View>
                            <Switch
                                value={prefs.lowDataCalls}
                                onValueChange={(v) => updatePref("lowDataCalls", v)}
                                trackColor={{ false: colors.neutral300, true: colors.primary }}
                                thumbColor={colors.white}
                            />
                        </View>
                    </View>

                    {/* Tip card */}
                    <View style={styles.tipCard}>
                        <Icons.Sparkle size={20} color={colors.primaryDark} weight="fill" />
                        <View style={{ flex: 1 }}>
                            <Typo size={13} fontWeight="700" color={colors.neutral900}>
                                Intelligent Smart Compression
                            </Typo>
                            <Typo size={11.5} color={colors.neutral600} style={{ marginTop: 2, lineHeight: 16 }}>
                                Bydrop automatically transcodes voice notes and compresses media on device before uploading, keeping your chats snappy and saving your cellular quota.
                            </Typo>
                        </View>
                    </View>
                </ScrollView>
            </View>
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
    scrollContent: {
        paddingHorizontal: spacingX._20,
        paddingBottom: verticalScale(40),
    },
    card: {
        backgroundColor: colors.white,
        borderRadius: radius._20,
        padding: spacingX._20,
        shadowColor: colors.black,
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.06,
        shadowRadius: 8,
        elevation: 2,
        marginBottom: verticalScale(14),
    },
    cardTopRow: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        gap: scale(12),
        marginBottom: verticalScale(14),
    },
    cleanBtn: {
        flexDirection: "row",
        alignItems: "center",
        flexShrink: 0,
        gap: scale(6),
        backgroundColor: colors.primary,
        paddingHorizontal: scale(14),
        paddingVertical: verticalScale(7),
        borderRadius: radius.full,
        shadowColor: colors.primaryDark,
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.2,
        shadowRadius: 4,
        elevation: 2,
    },
    cleanBtnDisabled: {
        backgroundColor: colors.neutral200,
        shadowOpacity: 0,
        elevation: 0,
    },
    barContainer: {
        height: verticalScale(10),
        borderRadius: radius.full,
        flexDirection: "row",
        overflow: "hidden",
        backgroundColor: colors.neutral100,
        marginBottom: verticalScale(14),
    },
    barSegment: {
        height: "100%",
    },
    legendGrid: {
        flexDirection: "row",
        flexWrap: "wrap",
        gap: scale(10),
    },
    legendItem: {
        flexDirection: "row",
        alignItems: "center",
        width: "47%",
        gap: scale(8),
    },
    dot: {
        width: scale(10),
        height: scale(10),
        borderRadius: radius.full,
    },
    sectionHeader: {
        flexDirection: "row",
        alignItems: "center",
        gap: scale(6),
        marginBottom: verticalScale(8),
        marginTop: verticalScale(4),
    },
    statRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: scale(12),
        paddingVertical: verticalScale(6),
    },
    statIconWrap: {
        width: scale(38),
        height: scale(38),
        borderRadius: radius._12,
        backgroundColor: colors.primaryLight,
        alignItems: "center",
        justifyContent: "center",
    },
    divider: {
        height: StyleSheet.hairlineWidth,
        backgroundColor: colors.neutral200,
        marginVertical: verticalScale(6),
    },
    resetBtn: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: scale(6),
        marginTop: verticalScale(12),
        paddingVertical: verticalScale(8),
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: colors.neutral200,
    },
    toggleRow: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        paddingVertical: verticalScale(9),
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: colors.neutral100,
    },
    tipCard: {
        flexDirection: "row",
        alignItems: "flex-start",
        gap: scale(12),
        backgroundColor: "rgba(255, 255, 255, 0.75)",
        borderRadius: radius._15,
        padding: spacingX._15,
        borderWidth: 1,
        borderColor: colors.primaryLight,
        marginTop: verticalScale(4),
    },
});