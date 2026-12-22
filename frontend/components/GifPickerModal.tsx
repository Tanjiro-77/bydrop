/**
 * frontend/components/GifPickerModal.tsx
 *
 * Fast animated GIF picker for Bydrop chats:
 * - Instant mood-categorized curated animated GIFs + real-time search.
 * - Real-time Giphy trending & search via authenticated backend proxy (`/api/giphy/*`).
 * - Supports picking raw animated .gif files from device storage without frame stripping.
 */

import React, { useEffect, useMemo, useState, useContext } from "react";
import {
    ActivityIndicator,
    FlatList,
    Modal,
    Platform,
    ScrollView,
    StyleSheet,
    TextInput,
    TouchableOpacity,
    TouchableWithoutFeedback,
    View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Image } from "expo-image";
import * as DocumentPicker from "expo-document-picker";
import * as Icons from "phosphor-react-native";
import Animated, { FadeIn, FadeInUp } from "react-native-reanimated";
import { colors, radius, spacingX, spacingY } from "../constants/theme";
import { scale, verticalScale } from "../utils/styling";
import { hapticTap } from "../utils/haptics";
import Typo from "./Typo";
import { BubblyAlert } from "./BubblyAlert";
import { useAuth } from "../contexts/authContext";
import { API_URL } from "../constants";
import { getAuthToken } from "../utils/secureStore";
import {
    createStickerPack,
    CustomSticker,
    CustomStickerPack,
    deleteStickerFromPack,
    deleteStickerPack,
    getStickerPacks,
    MAX_STICKER_PACKS,
} from "../utils/stickerStorage";
import { StickerMaskedView, StickerStudioModal } from "./StickerStudioModal";

export interface GifSelection {
    url?: string;
    localUri?: string;
    name: string;
    size?: number;
}

type GifCategory = "all" | "reactions" | "celebrate" | "love" | "funny" | "greetings";

interface CuratedGifItem {
    id: string;
    title: string;
    url: string;
    category: Exclude<GifCategory, "all">;
    tags: string;
}

interface GiphyApiGif {
    id: string;
    title: string;
    url: string;
    images: {
        fixed_width?: { url: string; width: string; height: string };
        downsized?: { url: string; width: string; height: string };
        original?: { url: string };
        [key: string]: any;
    };
    [key: string]: any;
}

const CURATED_GIFS: CuratedGifItem[] = [
    { id: "g1", title: "Mind Blown", url: "https://media.giphy.com/media/xT0xeJpnrWC4XWblEk/giphy.gif", category: "reactions", tags: "wow mind blown shocked amazed" },
    { id: "g2", title: "Big Applause", url: "https://media.giphy.com/media/7rj2ZgttvgomY/giphy.gif", category: "celebrate", tags: "clap applause bravo congrats" },
    { id: "g3", title: "Party Confetti", url: "https://media.giphy.com/media/l0MYt5jPR6QX5pnqM/giphy.gif", category: "celebrate", tags: "party dance confetti yay celebrate" },
    { id: "g4", title: "Heart Eyes", url: "https://media.giphy.com/media/l4pTdcifPZLpDjL1e/giphy.gif", category: "love", tags: "love heart cute crush" },
    { id: "g5", title: "Funny Laugh", url: "https://media.giphy.com/media/ZqlvCTNHpqrio/giphy.gif", category: "funny", tags: "lol haha laugh minions funny" },
    { id: "g6", title: "Hey There", url: "https://media.giphy.com/media/ASd0Ukj0y3qMM/giphy.gif", category: "greetings", tags: "hi hello wave hey ralph" },
    { id: "g7", title: "Thumbs Up", url: "https://media.giphy.com/media/111ebonMs90YLu/giphy.gif", category: "reactions", tags: "ok thumbs up agree cool" },
    { id: "g8", title: "Sending Hugs", url: "https://media.giphy.com/media/3M4NpbLCTxBqU/giphy.gif", category: "love", tags: "hug ghost love care" },
    { id: "g9", title: "Popcorn Ready", url: "https://media.giphy.com/media/tyqcJoNjNv0Fq/giphy.gif", category: "reactions", tags: "popcorn drama watch waiting" },
    { id: "g10", title: "Celebration Time", url: "https://media.giphy.com/media/artj92V8o75VPL7AeQ/giphy.gif", category: "celebrate", tags: "congrats win fireworks hype" },
    { id: "g11", title: "Good Morning", url: "https://media.giphy.com/media/KxbhQdZQ8Pvo47Hnti/giphy.gif", category: "greetings", tags: "morning coffee sunshine hi" },
    { id: "g12", title: "Cat Typing Fast", url: "https://media.giphy.com/media/JIX9t2j0ZTN9S/giphy.gif", category: "funny", tags: "cat typing work busy funny" },
    { id: "g13", title: "Chef's Kiss", url: "https://media.giphy.com/media/3o7aCWJavAgtBzLWrS/giphy.gif", category: "reactions", tags: "perfect kiss nice awesome" },
    { id: "g14", title: "Super Excited", url: "https://media.giphy.com/media/5GoVLqeAOo6PK/giphy.gif", category: "celebrate", tags: "excited jonah yay happy" },
    { id: "g15", title: "Sparkle Love", url: "https://media.giphy.com/media/26BRv0ThflsHCqDrG/giphy.gif", category: "love", tags: "hearts sparkle romance adore" },
    { id: "g16", title: "Facepalm", url: "https://media.giphy.com/media/6yRVg0HWzgS88/giphy.gif", category: "funny", tags: "facepalm oops sigh bruh" },
    { id: "g17", title: "Bye Bye", url: "https://media.giphy.com/media/42D3CxaINsAFemFuId/giphy.gif", category: "greetings", tags: "bye wave later cya" },
    { id: "g18", title: "High Five", url: "https://media.giphy.com/media/3oEjHV0z8S7WM4MwnK/giphy.gif", category: "celebrate", tags: "high five team yes win" },
];

const GIF_CATEGORIES: { key: GifCategory; label: string }[] = [
    { key: "all", label: "Trending" },
    { key: "reactions", label: "Reactions" },
    { key: "celebrate", label: "Celebrate" },
    { key: "love", label: "Love" },
    { key: "funny", label: "Funny" },
    { key: "greetings", label: "Hi / Bye" },
];

export const GifPickerModal = ({
    visible,
    onSelectGif,
    onSelectSticker,
    initialTab = "gifs",
    disableStickers = false,
    onClose,
}: {
    visible: boolean;
    onSelectGif: (selection: GifSelection) => void;
    onSelectSticker?: (sticker: CustomSticker) => void;
    initialTab?: "gifs" | "stickers";
    disableStickers?: boolean;
    onClose: () => void;
}) => {
    const insets = useSafeAreaInsets();
    const { token } = useAuth();
    const [activeTab, setActiveTab] = useState<"gifs" | "stickers">(initialTab);
    const [stickerPacks, setStickerPacks] = useState<CustomStickerPack[]>([]);
    const [activePackId, setActivePackId] = useState<string>("pack_default");
    const [showStickerStudio, setShowStickerStudio] = useState(false);
    const [showNewPackInput, setShowNewPackInput] = useState(false);
    const [newPackName, setNewPackName] = useState("");
    const [query, setQuery] = useState("");
    const [category, setCategory] = useState<GifCategory>("all");
    const [remoteResults, setRemoteResults] = useState<CuratedGifItem[]>([]);
    const [searchingRemote, setSearchingRemote] = useState(false);
    const [trendingGifs, setTrendingGifs] = useState<CuratedGifItem[]>([]);
    const [trendingLoading, setTrendingLoading] = useState(false);
    const [trendingError, setTrendingError] = useState(false);

    // Fetch trending GIFs from backend when modal opens (for "all" category)
    useEffect(() => {
        if (!visible) {
            setTrendingLoading(false);
            setTrendingError(false);
            return;
        }

        let cancelled = false;
        const fetchTrending = async () => {
            const authToken = token || (await getAuthToken());
            if (!authToken) {
                if (!cancelled) setTrendingLoading(false);
                return;
            }
            setTrendingLoading(true);
            setTrendingError(false);
            try {
                const res = await fetch(
                    `${API_URL}/api/giphy/trending?limit=30`,
                    {
                        headers: {
                            Authorization: `Bearer ${authToken}`,
                        },
                    }
                );
                const json = await res.json();
                if (cancelled) return;

                if (!json.success && json.msg?.includes("unavailable")) {
                    setTrendingError(true);
                    setTrendingLoading(false);
                    return;
                }

                if (res.ok && Array.isArray(json?.data)) {
                    setTrendingGifs(
                        (json.data as GiphyApiGif[])
                            .map((g) => ({
                                id: `giphy_${g.id}`,
                                title: g.title || "GIF",
                                url: g.images?.fixed_width?.url || g.images?.downsized?.url || g.images?.original?.url || "",
                                category: "reactions" as const,
                                tags: g.title || "",
                            }))
                            .filter((item) => Boolean(item.url))
                    );
                }
            } catch {
                if (!cancelled) setTrendingError(true);
            } finally {
                if (!cancelled) setTrendingLoading(false);
            }
        };

        fetchTrending();

        return () => {
            cancelled = true;
        };
    }, [visible, token]);

    useEffect(() => {
        if (!visible) {
            setQuery("");
            setCategory("all");
            setRemoteResults([]);
            setShowNewPackInput(false);
            setNewPackName("");
            return;
        }
        setActiveTab(disableStickers ? "gifs" : initialTab);
        getStickerPacks()
            .then((packs) => {
                setStickerPacks(packs);
                setActivePackId((prev) => (packs.some((p) => p.id === prev) ? prev : packs[0]?.id || "pack_default"));
            })
            .catch(() => {});
    }, [visible, initialTab, disableStickers]);

    useEffect(() => {
        const trimmed = query.trim();
        if (!visible) {
            setRemoteResults([]);
            setSearchingRemote(false);
            return;
        }

        // For search queries (min 2 chars)
        if (trimmed.length < 2) {
            setRemoteResults([]);
            setSearchingRemote(false);
            return;
        }

        let cancelled = false;
        const timer = setTimeout(async () => {
            const authToken = token || (await getAuthToken());
            if (!authToken) {
                if (!cancelled) {
                    setRemoteResults([]);
                    setSearchingRemote(false);
                }
                return;
            }
            setSearchingRemote(true);
            try {
                const res = await fetch(
                    `${API_URL}/api/giphy/search?q=${encodeURIComponent(trimmed)}&limit=18`,
                    {
                        headers: {
                            Authorization: `Bearer ${authToken}`,
                        },
                    }
                );
                const json = await res.json();
                // Handle 503 error for missing GIPHY key
                if (!cancelled && !res.ok) {
                    setRemoteResults([]);
                    return;
                }
                // GIPHY API v1: { data: [...] } where each gif has { id, title, images: { fixed_width, downsized }, url }
                if (!cancelled && Array.isArray(json?.data)) {
                    setRemoteResults(
                        (json.data as any[])
                            .map((g: any) => ({
                                id: `giphy_${g.id}`,
                                title: g.title || "GIF",
                                url: g.images?.fixed_width?.url || g.images?.downsized?.url || g.giphyUrl || g.url || "",
                                category: "reactions" as const,
                                tags: g.title || "",
                            }))
                            .filter((item: CuratedGifItem) => Boolean(item.url))
                    );
                } else if (!cancelled) {
                    setRemoteResults([]);
                }
            } catch {
                if (!cancelled) setRemoteResults([]);
            } finally {
                if (!cancelled) setSearchingRemote(false);
            }
        }, 300);

        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [query, token, visible]);

    const displayedGifs = useMemo(() => {
        const q = query.trim().toLowerCase();

        // When search has results, show matching remote GIFs regardless of category tab
        if (remoteResults.length > 0) {
            return remoteResults.filter((g) => {
                if (!q) return true;
                return g.title.toLowerCase().includes(q) || g.tags.toLowerCase().includes(q);
            });
        }

        // When category is "all", show trending GIFs from backend (or fall back to curated)
        if (category === "all") {
            if (trendingLoading) {
                return [];
            }
            if (trendingError) {
                // Fall back to curated GIFs when GIPHY is unavailable
                return CURATED_GIFS;
            }
            if (trendingGifs.length > 0) {
                return trendingGifs;
            }
            return CURATED_GIFS;
        }

        // For other categories, filter curated GIFs (category is never "all" here)
        return CURATED_GIFS.filter((g) => {
            if (g.category !== category) return false;
            if (!q) return true;
            return g.title.toLowerCase().includes(q) || g.tags.toLowerCase().includes(q);
        });
    }, [query, category, remoteResults, trendingGifs, trendingLoading, trendingError]);

    const handlePickLocalGif = async () => {
        hapticTap("medium");
        try {
            const res = await DocumentPicker.getDocumentAsync({
                type: "image/gif",
                copyToCacheDirectory: true,
                multiple: false,
            });
            if (!res.canceled && res.assets?.length) {
                const asset = res.assets[0];
                if (asset.size && asset.size > 15 * 1024 * 1024) {
                    BubblyAlert.alert("GIF Too Large", "Please choose a GIF under 15 MB.");
                    return;
                }
                onSelectGif({
                    localUri: asset.uri,
                    name: asset.name || "animated.gif",
                    size: asset.size || 0,
                });
            }
        } catch {
            BubblyAlert.alert("Error", "Could not open device GIF files.");
        }
    };

    const handleSendLink = () => {
        const q = query.trim();
        if (/^https?:\/\/.+\.gif(\?.*)?$/i.test(q)) {
            hapticTap("heavy");
            onSelectGif({ url: q, name: "linked.gif" });
        }
    };

    const isDirectGifLink = /^https?:\/\/.+\.gif(\?.*)?$/i.test(query.trim());

    // Show loading indicator when fetching trending GIFs for "all" category with search
    const showLoading = searchingRemote || (trendingLoading && category === "all" && !query.trim());

    // Determine if we should show "Powered By GIPHY" attribution
    const hasGiphyAttribution = remoteResults.length > 0 || (trendingGifs.length > 0 && category === "all" && !trendingError);
    const currentStickerPack = stickerPacks.find((p) => p.id === activePackId) || stickerPacks[0];

    const handleCreatePack = async () => {
        const res = await createStickerPack(newPackName);
        if (!res.ok) {
            BubblyAlert.alert("Sticker Packs", res.msg || "Could not create pack.");
            return;
        }
        setStickerPacks(res.packs);
        if (res.pack) setActivePackId(res.pack.id);
        setNewPackName("");
        setShowNewPackInput(false);
        hapticTap("success");
    };

    const handleDeletePack = (pack: CustomStickerPack) => {
        if (stickerPacks.length <= 1) return;
        BubblyAlert.alert(
            "Delete Pack",
            `Delete "${pack.name}" and its ${pack.stickers.length} sticker(s)?`,
            [
                { text: "Cancel", style: "cancel" },
                {
                    text: "Delete",
                    style: "destructive",
                    onPress: async () => {
                        const res = await deleteStickerPack(pack.id);
                        setStickerPacks(res.packs);
                        setActivePackId(res.packs[0]?.id || "pack_default");
                        hapticTap("warning");
                    },
                },
            ]
        );
    };

    const handleDeleteSticker = (stk: CustomSticker) => {
        BubblyAlert.alert("Delete Sticker", "Remove this custom sticker from your pack?", [
            { text: "Cancel", style: "cancel" },
            {
                text: "Delete",
                style: "destructive",
                onPress: async () => {
                    const next = await deleteStickerFromPack(stk.packId, stk.id);
                    setStickerPacks(next);
                    hapticTap("warning");
                },
            },
        ]);
    };

    return (
        <Modal
            visible={visible}
            transparent
            animationType="fade"
            onRequestClose={onClose}
            statusBarTranslucent
        >
            <TouchableWithoutFeedback onPress={onClose}>
                <View style={styles.overlay}>
                    <TouchableWithoutFeedback>
                        <Animated.View
                            entering={FadeInUp.duration(240).springify()}
                            style={[
                                styles.sheet,
                                { paddingBottom: Math.max(insets.bottom, spacingY._15) + spacingY._8 },
                            ]}
                        >
                            <View style={styles.handle} />

                            <View style={styles.headerRow}>
                                {!disableStickers && onSelectSticker ? (
                                    <View style={styles.modeTabs}>
                                        <TouchableOpacity
                                            style={[styles.modeTab, activeTab === "gifs" && styles.modeTabActive]}
                                            onPress={() => {
                                                hapticTap("light");
                                                setActiveTab("gifs");
                                            }}
                                        >
                                            <Typo size={12.5} fontWeight="800" color={activeTab === "gifs" ? colors.black : colors.neutral600}>
                                                GIFs
                                            </Typo>
                                        </TouchableOpacity>
                                        <TouchableOpacity
                                            style={[styles.modeTab, activeTab === "stickers" && styles.modeTabActive]}
                                            onPress={() => {
                                                hapticTap("light");
                                                setActiveTab("stickers");
                                            }}
                                        >
                                            <Typo size={12.5} fontWeight="800" color={activeTab === "stickers" ? colors.black : colors.neutral600}>
                                                Stickers
                                            </Typo>
                                        </TouchableOpacity>
                                    </View>
                                ) : (
                                    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                                        <View style={styles.gifBadgeTitle}>
                                            <Typo size={11} fontWeight="900" color={colors.white}>GIF</Typo>
                                        </View>
                                        <Typo size={16.5} fontWeight="800" color={colors.neutral900}>
                                            Send Animated GIF
                                        </Typo>
                                    </View>
                                )}
                                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                                    {activeTab === "gifs" ? (
                                        <TouchableOpacity
                                            onPress={handlePickLocalGif}
                                            style={styles.deviceBtn}
                                            activeOpacity={0.8}
                                        >
                                            <Icons.FolderOpen size={14} color={colors.primaryDark} weight="bold" />
                                            <Typo size={11.5} fontWeight="700" color={colors.primaryDark}>
                                                Device GIF
                                            </Typo>
                                        </TouchableOpacity>
                                    ) : (
                                        <TouchableOpacity
                                            onPress={() => {
                                                hapticTap("medium");
                                                setShowStickerStudio(true);
                                            }}
                                            style={styles.deviceBtn}
                                            activeOpacity={0.8}
                                        >
                                            <Icons.Plus size={14} color={colors.primaryDark} weight="bold" />
                                            <Typo size={11.5} fontWeight="700" color={colors.primaryDark}>
                                                Create Sticker
                                            </Typo>
                                        </TouchableOpacity>
                                    )}
                                    <TouchableOpacity
                                        onPress={() => {
                                            hapticTap("light");
                                            onClose();
                                        }}
                                        style={styles.closeBtn}
                                    >
                                        <Icons.X size={16} color={colors.neutral600} weight="bold" />
                                    </TouchableOpacity>
                                </View>
                            </View>

                            {activeTab === "gifs" ? (
                                <>

                        <View style={styles.searchWrap}>
                            <Icons.MagnifyingGlass size={16} color={colors.neutral400} weight="bold" />
                            <TextInput
                                value={query}
                                onChangeText={setQuery}
                                placeholder="Search GIFs or paste a .gif URL..."
                                placeholderTextColor={colors.neutral400}
                                autoCapitalize="none"
                                autoCorrect={false}
                                style={styles.searchInput}
                            />
                            {showLoading ? (
                                <ActivityIndicator size="small" color={colors.primaryDark} />
                            ) : isDirectGifLink ? (
                                <TouchableOpacity onPress={handleSendLink} style={styles.sendUrlBtn}>
                                    <Typo size={11} fontWeight="800" color={colors.black}>Send</Typo>
                                </TouchableOpacity>
                            ) : query.length > 0 ? (
                                <TouchableOpacity onPress={() => setQuery("")}>
                                    <Icons.XCircle size={17} color={colors.neutral400} weight="fill" />
                                </TouchableOpacity>
                            ) : null}
                        </View>

                        <View>
                            <ScrollView
                                horizontal
                                showsHorizontalScrollIndicator={false}
                                contentContainerStyle={styles.catScroll}
                            >
                                {GIF_CATEGORIES.map((c) => {
                                    const active = category === c.key;
                                    return (
                                        <TouchableOpacity
                                            key={c.key}
                                            onPress={() => {
                                                hapticTap("light");
                                                setCategory(c.key);
                                            }}
                                            style={[styles.catPill, active && styles.catPillActive]}
                                            activeOpacity={0.75}
                                        >
                                            <Typo
                                                size={11.5}
                                                fontWeight={active ? "800" : "600"}
                                                color={active ? colors.neutral900 : colors.neutral500}
                                            >
                                                {c.label}
                                            </Typo>
                                        </TouchableOpacity>
                                    );
                                })}
                            </ScrollView>
                        </View>

                        <FlatList
                            data={displayedGifs}
                            numColumns={2}
                            keyExtractor={(item) => item.id}
                            columnWrapperStyle={styles.gridRow}
                            contentContainerStyle={styles.gridContent}
                            showsVerticalScrollIndicator={false}
                            keyboardShouldPersistTaps="handled"
                            initialNumToRender={8}
                            maxToRenderPerBatch={8}
                            windowSize={5}
                            removeClippedSubviews={false}
                            renderItem={({ item }) => (
                                <TouchableOpacity
                                    style={styles.gifTile}
                                    activeOpacity={0.82}
                                    onPress={() => {
                                        hapticTap("heavy");
                                        onSelectGif({ url: item.url, name: `${item.title}.gif` });
                                    }}
                                >
                                    <Image
                                        source={item.url}
                                        style={styles.gifImage}
                                        contentFit="cover"
                                        cachePolicy="memory-disk"
                                        autoplay={true}
                                    />
                                    <View style={styles.gifOverlayLabel}>
                                        <Typo size={10.5} fontWeight="700" color={colors.white} textProps={{ numberOfLines: 1 }}>
                                            {item.title}
                                        </Typo>
                                    </View>
                                </TouchableOpacity>
                            )}
                            ListEmptyComponent={
                                <Animated.View entering={FadeIn.duration(180)} style={styles.emptyWrap}>
                                    {trendingLoading && category === "all" ? (
                                        <>
                                            <ActivityIndicator size="large" color={colors.primary} />
                                            <Typo size={12} color={colors.neutral400} style={{ textAlign: "center" }}>
                                                Loading trending GIFs...
                                            </Typo>
                                        </>
                                    ) : trendingError && category === "all" ? (
                                        <>
                                            <Typo size={13.5} fontWeight="700" color={colors.neutral600}>
                                                GIPHY Unavailable
                                            </Typo>
                                            <Typo size={12} color={colors.neutral400} style={{ textAlign: "center" }}>
                                                Showing curated GIFs instead. Try searching or paste a .gif link below.
                                            </Typo>
                                        </>
                                    ) : (
                                        <>
                                            <Typo size={13.5} fontWeight="700" color={colors.neutral600}>
                                                No matching GIFs
                                            </Typo>
                                            <Typo size={12} color={colors.neutral400} style={{ textAlign: "center" }}>
                                                Try another keyword, paste a direct .gif link, or pick a GIF file from your device.
                                            </Typo>
                                        </>
                                    )}
                                </Animated.View>
                            }
                        />
                        {hasGiphyAttribution && (
                            <View style={styles.attributionWrap}>
                                <Typo size={11} fontWeight="600" color={colors.neutral500}>
                                    Powered By GIPHY
                                </Typo>
                            </View>
                        )}
                                </>
                            ) : (
                                <>
                                    <View>
                                        <ScrollView
                                            horizontal
                                            showsHorizontalScrollIndicator={false}
                                            contentContainerStyle={styles.catScroll}
                                        >
                                            {stickerPacks.map((p) => {
                                                const active = p.id === (currentStickerPack?.id || activePackId);
                                                return (
                                                    <TouchableOpacity
                                                        key={p.id}
                                                        onPress={() => {
                                                            hapticTap("light");
                                                            setActivePackId(p.id);
                                                        }}
                                                        onLongPress={() => handleDeletePack(p)}
                                                        style={[styles.catPill, active && styles.catPillActive]}
                                                    >
                                                        <Typo
                                                            size={11.5}
                                                            fontWeight={active ? "800" : "600"}
                                                            color={active ? colors.neutral900 : colors.neutral500}
                                                        >
                                                            {p.name} ({p.stickers.length})
                                                        </Typo>
                                                    </TouchableOpacity>
                                                );
                                            })}
                                            {stickerPacks.length < MAX_STICKER_PACKS && (
                                                <TouchableOpacity
                                                    onPress={() => setShowNewPackInput((v) => !v)}
                                                    style={[styles.catPill, { backgroundColor: colors.primaryLight }]}
                                                >
                                                    <Typo size={11.5} fontWeight="700" color={colors.primaryDark}>
                                                        + Pack
                                                    </Typo>
                                                </TouchableOpacity>
                                            )}
                                        </ScrollView>
                                    </View>

                                    {showNewPackInput && (
                                        <View style={styles.newPackRow}>
                                            <TextInput
                                                value={newPackName}
                                                onChangeText={setNewPackName}
                                                placeholder="New pack name (e.g. Reactions)..."
                                                placeholderTextColor={colors.neutral400}
                                                style={styles.newPackInput}
                                                maxLength={28}
                                            />
                                            <TouchableOpacity onPress={handleCreatePack} style={styles.sendUrlBtn}>
                                                <Typo size={11.5} fontWeight="800" color={colors.black}>Create</Typo>
                                            </TouchableOpacity>
                                        </View>
                                    )}

                                    <FlatList
                                        key="stickers_grid"
                                        data={currentStickerPack?.stickers || []}
                                        numColumns={3}
                                        keyExtractor={(item) => item.id}
                                        columnWrapperStyle={{ gap: spacingX._10 }}
                                        contentContainerStyle={styles.gridContent}
                                        showsVerticalScrollIndicator={false}
                                        renderItem={({ item }) => (
                                            <TouchableOpacity
                                                style={styles.stickerTile}
                                                activeOpacity={0.8}
                                                onPress={() => {
                                                    hapticTap("heavy");
                                                    onSelectSticker?.(item);
                                                }}
                                                onLongPress={() => handleDeleteSticker(item)}
                                            >
                                                <StickerMaskedView
                                                    uri={item.imageUri}
                                                    shape={item.shape}
                                                    size={scale(92)}
                                                    caption={item.caption}
                                                    captionColor={item.captionColor}
                                                    captionOutline={item.captionOutline}
                                                />
                                            </TouchableOpacity>
                                        )}
                                        ListEmptyComponent={
                                            <View style={styles.emptyWrap}>
                                                <Icons.Sticker size={38} color={colors.primaryDark} weight="duotone" />
                                                <Typo size={14} fontWeight="700" color={colors.neutral700}>
                                                    No Stickers in "{currentStickerPack?.name || "Pack"}"
                                                </Typo>
                                                <Typo size={12} color={colors.neutral500} style={{ textAlign: "center" }}>
                                                    Create a custom photo sticker with Circle, Star, Heart, or Squircle masks.
                                                </Typo>
                                                <TouchableOpacity
                                                    onPress={() => setShowStickerStudio(true)}
                                                    style={[styles.deviceBtn, { paddingVertical: verticalScale(8), paddingHorizontal: scale(14), marginTop: 4 }]}
                                                >
                                                    <Icons.Plus size={14} color={colors.primaryDark} weight="bold" />
                                                    <Typo size={12.5} fontWeight="800" color={colors.primaryDark}>
                                                        Create First Sticker
                                                    </Typo>
                                                </TouchableOpacity>
                                            </View>
                                        }
                                    />
                                </>
                            )}
                        </Animated.View>
                    </TouchableWithoutFeedback>
                </View>
            </TouchableWithoutFeedback>

            <StickerStudioModal
                visible={showStickerStudio}
                packs={stickerPacks}
                defaultPackId={currentStickerPack?.id}
                onClose={() => setShowStickerStudio(false)}
                onSaved={(nextPacks, packId) => {
                    setStickerPacks(nextPacks);
                    setActivePackId(packId);
                }}
            />
        </Modal>
    );
};

const styles = StyleSheet.create({
    overlay: {
        flex: 1,
        backgroundColor: "rgba(0,0,0,0.48)",
        justifyContent: "flex-end",
    },
    attributionWrap: {
        alignItems: "center",
        paddingVertical: verticalScale(8),
    },
    sheet: {
        height: "74%",
        backgroundColor: colors.white,
        borderTopLeftRadius: radius._24,
        borderTopRightRadius: radius._24,
        paddingHorizontal: spacingX._15,
        paddingTop: spacingY._10,
        gap: verticalScale(10),
    },
    handle: {
        width: scale(40),
        height: 4,
        borderRadius: 2,
        backgroundColor: colors.neutral300,
        alignSelf: "center",
    },
    headerRow: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
    },
    gifBadgeTitle: {
        backgroundColor: "#7c3aed",
        paddingHorizontal: scale(8),
        paddingVertical: verticalScale(3),
        borderRadius: radius._8,
    },
    deviceBtn: {
        flexDirection: "row",
        alignItems: "center",
        gap: 4,
        backgroundColor: "#fef3c7",
        borderRadius: radius.full,
        paddingHorizontal: scale(10),
        paddingVertical: verticalScale(5),
    },
    closeBtn: {
        width: 30,
        height: 30,
        borderRadius: 15,
        backgroundColor: colors.neutral100,
        alignItems: "center",
        justifyContent: "center",
    },
    searchWrap: {
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        backgroundColor: colors.neutral100,
        borderRadius: radius._12,
        paddingHorizontal: spacingX._12,
        height: verticalScale(40),
        borderWidth: 1,
        borderColor: colors.neutral200,
    },
    searchInput: {
        flex: 1,
        fontSize: 13.5,
        color: colors.neutral900,
        paddingVertical: 0,
    },
    sendUrlBtn: {
        backgroundColor: colors.primary,
        paddingHorizontal: scale(10),
        paddingVertical: verticalScale(4),
        borderRadius: radius.full,
    },
    catScroll: {
        gap: 7,
        paddingVertical: 2,
    },
    catPill: {
        paddingHorizontal: scale(12),
        paddingVertical: verticalScale(6),
        borderRadius: radius.full,
        backgroundColor: colors.neutral100,
    },
    catPillActive: {
        backgroundColor: colors.primaryLight,
        borderWidth: 1,
        borderColor: colors.primary,
    },
    gridContent: {
        gap: spacingY._10,
        paddingBottom: spacingY._20,
    },
    gridRow: {
        gap: spacingX._10,
    },
    gifTile: {
        flex: 1,
        height: verticalScale(120),
        borderRadius: radius._12,
        overflow: "hidden",
        backgroundColor: colors.neutral900,
        borderWidth: 1,
        borderColor: colors.neutral200,
    },
    gifImage: {
        width: "100%",
        height: "100%",
    },
    modeTabs: {
        flexDirection: "row",
        backgroundColor: colors.neutral100,
        borderRadius: radius.full,
        padding: 3,
    },
    modeTab: {
        paddingHorizontal: scale(14),
        paddingVertical: verticalScale(5),
        borderRadius: radius.full,
    },
    modeTabActive: {
        backgroundColor: colors.primary,
    },
    newPackRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: scale(8),
        backgroundColor: colors.neutral50,
        borderWidth: 1,
        borderColor: colors.neutral200,
        borderRadius: radius._12,
        paddingHorizontal: spacingX._10,
        paddingVertical: verticalScale(6),
    },
    newPackInput: {
        flex: 1,
        fontSize: 13,
        color: colors.neutral900,
        paddingVertical: 0,
    },
    stickerTile: {
        flex: 1 / 3,
        alignItems: "center",
        justifyContent: "center",
        paddingVertical: verticalScale(6),
        backgroundColor: colors.neutral50,
        borderRadius: radius._15,
        borderWidth: 1,
        borderColor: colors.neutral200,
    },
    gifOverlayLabel: {
        position: "absolute",
        bottom: 0,
        left: 0,
        right: 0,
        backgroundColor: "rgba(0,0,0,0.48)",
        paddingHorizontal: scale(8),
        paddingVertical: verticalScale(3),
    },
    emptyWrap: {
        paddingVertical: verticalScale(36),
        paddingHorizontal: spacingX._20,
        alignItems: "center",
        gap: 6,
    },
});
