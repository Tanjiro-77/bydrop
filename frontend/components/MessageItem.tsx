import {
    StyleSheet, View, Modal, FlatList, ActivityIndicator,
    TouchableOpacity, TouchableWithoutFeedback,
    Pressable, TextInput, Dimensions, ScrollView, Linking,
    PanResponder, Animated as RNAnimated, Platform,
    KeyboardAvoidingView, useWindowDimensions, AppState,
} from 'react-native'
import { isSafeExternalUrl } from '../utils/deepLink'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { BubblyAlert } from './BubblyAlert'
import React, { useState, useMemo, useEffect, useRef } from 'react'
import { AttachmentMetaProps, MessageProps, PollProps, ReactionProps, ReplyToProps } from "../types"
import { useAuth } from "../contexts/authContext"
import { colors, radius, spacingX, spacingY } from "../constants/theme"
import { scale, verticalScale } from "../utils/styling"
import Avatar from "./Avatar"
import Typo from "./Typo"
import moment from "moment"
import { Image } from "expo-image"
import * as Icons from "phosphor-react-native"
import * as Clipboard from 'expo-clipboard'
import Animated, {
    FadeIn, FadeInUp, FadeOut, FadeOutDown,
    useSharedValue, useAnimatedStyle, withTiming, withRepeat
} from "react-native-reanimated"
import ImageViewing from "react-native-image-viewing"
import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio'
import { deleteMessage, editMessage, votePoll, closePoll, toggleStarMessage, pinMessage, unpinMessage, openViewOnce, toggleChecklistItem, interactRichCard } from "../socket/socketEvents"
import { getFileIcon, formatFileSize } from "../services/imageService"
import { translateMessage, transcribeVoiceMessage, getCachedVoiceTranscript } from "../services/chatService"
import { encryptMessagePayload, getOrCreateConversationKey } from "../utils/e2ee"
import FormattedText from "./FormattedText"
import { ChecklistCardBubble, CountdownCardBubble, DoodleCardBubble, EventCardBubble, GameCardBubble, SplitBillCardBubble, WyrCardBubble } from "./RichChatFeatures"
import { StickerMaskedView } from "./StickerStudioModal"
import {
    BubbleCornerStyle,
    ChatFontScale,
    DEFAULT_FAVORITE_REACTIONS,
    EventRsvpChoice,
    formatRichPreviewText,
    getFavoriteReactions,
    getLocalChecklistOverrides,
    getLocalEventRsvp,
    getLocalSilentIds,
    getLocalSplitOverrides,
    getLocalWyrPick,
    getVoiceSpeedPref,
    parseBubblyCard,
    saveVoiceSpeedPref,
    setLocalEventRsvp,
    setLocalWyrPick,
    subscribeFeatureUpdates,
    toggleLocalChecklistOverride,
    toggleLocalSplitPaid,
} from "../utils/featureStorage"
import { hapticTap } from "../utils/haptics"
import { formatTime12h } from "../utils/chatCache"
import { scheduleMessageReminder } from "../services/reminderService"

const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get('window');

// ── Format seconds ──
const formatDuration = (seconds: number): string => {
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
};

// ─────────────────────────────────────────────
// EMOJI KEYWORDS (enables text search like "heart", "fire", "smile")
// ─────────────────────────────────────────────
const EMOJI_KEYWORDS: Record<string, string> = {
    "❤️": "heart love red", "🧡": "heart love orange", "💛": "heart love yellow", "💚": "heart love green",
    "💙": "heart love blue", "💜": "heart love purple", "🖤": "heart love black", "🤍": "heart love white",
    "😂": "laugh crying funny joy lol haha", "🤣": "rofl laugh funny lol", "😍": "love heart eyes cute",
    "🥰": "love smiling hearts cute", "😘": "kiss love heart", "😊": "smile happy blush",
    "😎": "cool sunglasses", "🤩": "star eyes excited amazing", "🥳": "party celebrate birthday",
    "😭": "cry sad sob tears", "😢": "sad cry tear", "😡": "angry mad rage", "😱": "shock scream omg",
    "😮": "wow surprise gasp", "🤯": "mind blown shocked", "🤔": "think hmm wonder",
    "🙄": "eye roll annoyed", "😴": "sleep tired zzz", "😀": "smile happy grin", "😁": "smile grin happy",
    "👍": "thumbs up yes ok good nice like", "👎": "thumbs down no bad dislike", "👏": "clap applause bravo",
    "🙌": "celebrate praise yay hands", "🙏": "please thanks pray namaste", "🤝": "handshake deal agree",
    "👌": "ok perfect nice", "✌️": "peace victory", "🤞": "fingers crossed luck", "🤟": "love you rock",
    "👋": "wave hi hello bye", "🫶": "heart hands love", "💪": "strong muscle gym flex",
    "🔥": "fire hot lit flame", "💯": "100 hundred perfect", "✨": "sparkle shine magic",
    "💫": "star dizzy sparkle", "🎉": "party tada celebrate congrats", "🎊": "confetti party celebrate",
    "🚀": "rocket launch space fast", "💀": "skull dead rip", "☠️": "skull danger", "💩": "poop",
};

// ─────────────────────────────────────────────
// EMOJI CATEGORIES
// ─────────────────────────────────────────────
const EMOJI_CATEGORIES: { icon: string; label: string; emojis: string[] }[] = [
    {
        icon: "⭐",
        label: "Quick",
        emojis: [
            "❤️", "😂", "🤣", "😍", "🥰", "😘", "😊", "😎", "🤩", "🥳",
            "😭", "😢", "😡", "😱", "😮", "😲", "🤯", "🤔", "🙄", "😴",
            "👍", "👎", "👏", "🙌", "🙏", "🤝", "👌", "✌️", "🤞", "🤟",
            "🔥", "💯", "✨", "💫", "🎉", "🎊", "🚀", "💀", "☠️", "💩",
        ],
    },
    {
        icon: "😀",
        label: "Smileys",
        emojis: [
            "😀", "😃", "😄", "😁", "😆", "😅", "🤣", "😂", "🙂", "🙃",
            "😉", "😊", "😇", "🥰", "😍", "🤩", "😘", "😗", "😚", "😙",
            "🥲", "😋", "😛", "😜", "🤪", "😝", "🤑", "🤗", "🤭", "🤫",
            "🤔", "🫡", "🤐", "🤨", "😐", "😑", "😶", "🫥", "😏", "😒",
            "🙄", "😬", "😮‍💨", "🤥", "😌", "😔", "😪", "🤤", "😴", "😷",
            "🤒", "🤕", "🤢", "🤮", "🤧", "🥵", "🥶", "🥴", "😵", "😵‍💫",
            "🤯", "🤠", "🥳", "🥸", "😎", "🤓", "🧐", "😕", "😟", "🙁",
            "☹️", "😮", "😯", "😲", "😳", "🥺", "😦", "😧", "😨", "😰",
            "😥", "😢", "😭", "😱", "😖", "😣", "😞", "😓", "😩", "😫",
            "🥱", "😤", "😡", "😠", "🤬", "😈", "👿", "💀", "☠️", "💩",
            "🤡", "👹", "👺", "👻", "👽", "👾", "🤖",
        ],
    },
    {
        icon: "🧑",
        label: "People",
        emojis: [
            "👶", "🧒", "👦", "👧", "🧑", "👱", "👨", "👩", "🧔", "👴",
            "👵", "🙍", "🙎", "🙅", "🙆", "💁", "🙋", "🧏", "🙇", "🤦",
            "🤷", "👮", "🕵️", "💂", "🥷", "👷", "🤴", "👸", "👰", "🤵",
            "🎅", "🤶", "🧙", "🧚", "🧛", "🧜", "🧝", "🧞", "🧟", "🦸",
            "🦹", "💇", "💆", "🧖", "🧗", "🏃", "🚶", "🧘", "🕺", "💃",
        ],
    },
    {
        icon: "👋",
        label: "Gestures",
        emojis: [
            "👋", "🤚", "🖐️", "✋", "🖖", "👌", "🤌", "🤏", "✌️", "🤞",
            "🤟", "🤘", "🤙", "👈", "👉", "👆", "👇", "☝️", "👍", "👎",
            "✊", "👊", "🤛", "🤜", "👏", "🙌", "👐", "🤲", "🤝", "🙏",
            "✍️", "💅", "🤳", "💪", "🦾", "🫶",
        ],
    },
    {
        icon: "❤️",
        label: "Hearts",
        emojis: [
            "❤️", "🧡", "💛", "💚", "💙", "💜", "🖤", "🤍", "🤎", "🩷",
            "🩵", "🩶", "💔", "❤️‍🔥", "❤️‍🩹", "❣️", "💕", "💞", "💓", "💗",
            "💖", "💘", "💝", "💟", "💌", "💋", "💯", "💫", "💥", "💢",
            "💦", "💨", "💤", "✨", "🌟", "⭐", "🌈", "🔥", "💎", "🏆",
        ],
    },
    {
        icon: "🎉",
        label: "Fun",
        emojis: [
            "🎉", "🎊", "🎈", "🎁", "🎀", "🏆", "🥇", "🥈", "🥉", "🎯",
            "🚀", "💫", "✨", "🌟", "🔥", "💯", "🎵", "🎶", "🎸", "🎹",
            "🥁", "🎺", "🎷", "🎻", "🎤", "🎧", "🎬", "🎮", "🕹️", "🎲",
            "🎪", "🎭", "🎨", "🪄", "🎩", "🎫", "🎟️", "🧩", "🪅", "🎃",
        ],
    },
    {
        icon: "🐶",
        label: "Animals",
        emojis: [
            "🐶", "🐱", "🐭", "🐹", "🐰", "🦊", "🐻", "🐼", "🐨", "🐯",
            "🦁", "🐮", "🐷", "🐸", "🐵", "🙈", "🙉", "🙊", "🐔", "🐧",
            "🐦", "🐤", "🦆", "🦅", "🦉", "🦇", "🐺", "🐗", "🐴", "🦄",
            "🐝", "🐛", "🦋", "🐌", "🐞", "🐜", "🐢", "🐍", "🦎", "🐙",
            "🦑", "🦀", "🐠", "🐟", "🐡", "🦈", "🐬", "🐳", "🐋", "🦭",
        ],
    },
    {
        icon: "🌿",
        label: "Nature",
        emojis: [
            "🌱", "🌿", "☘️", "🍀", "🎋", "🍃", "🍂", "🍁", "🌾", "🌵",
            "🌲", "🌳", "🌴", "🪴", "🌷", "🌹", "🥀", "🌺", "🌸", "🌼",
            "🌻", "💐", "🌞", "🌝", "🌚", "🌙", "⭐", "🌟", "✨", "⚡",
            "☀️", "🌤️", "⛅", "🌧️", "⛈️", "🌨️", "❄️", "☃️", "🌈", "🌊",
        ],
    },
    {
        icon: "🍕",
        label: "Food",
        emojis: [
            "🍎", "🍊", "🍋", "🍌", "🍉", "🍇", "🍓", "🫐", "🍒", "🍑",
            "🥭", "🍍", "🥥", "🥝", "🍅", "🍆", "🥑", "🥦", "🌽", "🥕",
            "🧄", "🥔", "🍞", "🥐", "🧀", "🥚", "🍳", "🥞", "🥓", "🍗",
            "🍖", "🌭", "🍔", "🍟", "🍕", "🌮", "🌯", "🍝", "🍜", "🍛",
            "🍣", "🍱", "🍤", "🍙", "🍚", "🍧", "🍨", "🍦", "🧁", "🍰",
            "🎂", "🍭", "🍬", "🍫", "🍿", "🍩", "🍪",
        ],
    },
    {
        icon: "⚽",
        label: "Sports",
        emojis: [
            "⚽", "🏀", "🏈", "⚾", "🎾", "🏐", "🏉", "🎱", "🏓", "🏸",
            "🥊", "🥋", "🥇", "🥈", "🥉", "🏆", "🏅", "🎽", "🛹", "⛸️",
            "🎿", "🏋️", "🤸", "⛹️", "🏄", "🏊", "🚴", "🏎️", "💪", "🔥",
        ],
    },
    {
        icon: "✈️",
        label: "Travel",
        emojis: [
            "🚗", "🚕", "🚙", "🚌", "🏎️", "🚓", "🚑", "🚒", "🛻", "🚚",
            "🛵", "🏍️", "🚲", "🛴", "🚆", "🚇", "🚊", "🚉", "✈️", "🛫",
            "🛬", "🚁", "🚀", "🛸", "⛵", "🚤", "🛥️", "🚢", "🗽", "🗼",
            "🏰", "🏯", "🏟️", "🏛️", "⛺", "🏖️", "🏝️", "🏜️", "🌋", "🏔️",
        ],
    },
    {
        icon: "💻",
        label: "Tech",
        emojis: [
            "💻", "🖥️", "🖨️", "⌨️", "🖱️", "💾", "💿", "📀", "📱", "📲",
            "☎️", "📞", "📟", "📠", "🔋", "🔌", "💡", "🔦", "📡", "📷",
            "📸", "📹", "🎥", "📺", "📻", "🎙️", "⏱️", "⏰", "⌚", "🧮",
            "🔬", "🔭", "🧪", "🧬", "⚙️", "🔧", "🔨", "🛠️", "🔩",
        ],
    },
    {
        icon: "📚",
        label: "Objects",
        emojis: [
            "📚", "📖", "📕", "📗", "📘", "📙", "📓", "📔", "📒", "📝",
            "📃", "📜", "📄", "📑", "🔖", "🏷️", "💰", "💵", "💳", "🪙",
            "💎", "⚖️", "🔑", "🗝️", "🔒", "🔓", "🔨", "🪓", "⛏️", "🔧",
            "🔩", "⚙️", "🔫", "🧲", "🪜", "🧯", "🛒", "🎒", "👜", "👛",
            "💼", "📦", "✉️", "📧", "📬", "📮", "📫",
        ],
    },
    {
        icon: "🔣",
        label: "Symbols",
        emojis: [
            "❤️", "💔", "❣️", "💕", "💞", "💓", "💗", "💖", "💘", "💝",
            "💟", "✅", "❌", "⭕", "❗", "❕", "❓", "❔", "‼️", "⁉️",
            "⚠️", "🚫", "⛔", "🔞", "♻️", "✔️", "☑️", "🔴", "🟠", "🟡",
            "🟢", "🔵", "🟣", "⚫", "⚪", "🟤", "🔶", "🔷", "🔸", "🔹",
            "➕", "➖", "✖️", "➗", "🟰", "™️", "©️", "®️", "🔱", "⚜️",
            "☮️", "☯️", "✝️", "🕉️", "✡️",
        ],
    },
];

const EMOJI_COLUMNS = 8;
const CELL_SIZE = (SCREEN_WIDTH - scale(40)) / EMOJI_COLUMNS;

// ─────────────────────────────────────────────
// EMOJI GRID POPUP
// ─────────────────────────────────────────────
const EmojiGridPopup = ({
    visible, onSelect, onClose, currentUserReaction,
}: {
    visible: boolean;
    onSelect: (emoji: string) => void;
    onClose: () => void;
    currentUserReaction?: string;
}) => {
    const insets = useSafeAreaInsets();
    const { width: winWidth, height: winHeight } = useWindowDimensions();
    const cellSize = Math.floor((winWidth - spacingX._10 * 2 - scale(4)) / EMOJI_COLUMNS);
    const [search, setSearch] = useState('');
    const [activeCategory, setActiveCategory] = useState(0);

    const filteredEmojis = useMemo(() => {
        const q = search.trim().toLowerCase();
        if (!q) return null;
        return EMOJI_CATEGORIES.flatMap(c => {
            const catMatches = c.label.toLowerCase().includes(q);
            return c.emojis.filter(e => {
                if (e.includes(q) || catMatches) return true;
                const kw = EMOJI_KEYWORDS[e];
                return kw ? kw.includes(q) : false;
            });
        });
    }, [search]);

    const displayEmojis = filteredEmojis ?? EMOJI_CATEGORIES[activeCategory].emojis;

    const handleClose = () => { setSearch(''); setActiveCategory(0); onClose(); };
    const handleSelect = (emoji: string) => { setSearch(''); setActiveCategory(0); onSelect(emoji); };

    if (!visible) return null;

    return (
        <Modal visible={visible} transparent animationType="none" onRequestClose={handleClose} statusBarTranslucent>
            <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
            <TouchableWithoutFeedback onPress={handleClose}>
                <Animated.View entering={FadeIn.duration(150)} exiting={FadeOut.duration(150)} style={popupStyles.overlay}>
                    <TouchableWithoutFeedback>
                        <Animated.View
                            entering={FadeInUp.duration(300).springify()}
                            exiting={FadeOutDown.duration(200)}
                            style={[
                                popupStyles.sheet,
                                {
                                    height: Math.min(winHeight * 0.65, 520),
                                    paddingBottom: Math.max(insets.bottom, spacingY._20) + spacingY._8,
                                },
                            ]}
                        >
                            <View style={popupStyles.handle} />
                            <View style={popupStyles.header}>
                                <View style={popupStyles.headerLeft}>
                                    <Typo size={17} fontWeight="700" color={colors.neutral900}>React</Typo>
                                    {currentUserReaction && (
                                        <View style={popupStyles.currentBadge}>
                                            <Typo size={14}>{currentUserReaction}</Typo>
                                            <Typo size={11} color={colors.neutral500} fontWeight="500">Your reaction</Typo>
                                        </View>
                                    )}
                                </View>
                                <TouchableOpacity onPress={handleClose} activeOpacity={0.7} style={popupStyles.closeBtn}>
                                    <Icons.X size={verticalScale(15)} color={colors.neutral600} weight="bold" />
                                </TouchableOpacity>
                            </View>
                            <View style={popupStyles.searchWrap}>
                                <Icons.MagnifyingGlass size={verticalScale(15)} color={colors.neutral400} />
                                <TextInput
                                    value={search}
                                    onChangeText={setSearch}
                                    placeholder="Search emoji..."
                                    placeholderTextColor={colors.neutral400}
                                    style={popupStyles.searchInput}
                                />
                                {search.length > 0 && (
                                    <TouchableOpacity onPress={() => setSearch('')} activeOpacity={0.7}>
                                        <Icons.XCircle size={verticalScale(16)} color={colors.neutral400} weight="fill" />
                                    </TouchableOpacity>
                                )}
                            </View>
                            {!search.trim() && (
                                <View style={popupStyles.categoryRow}>
                                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={popupStyles.categoryScroll}>
                                        {EMOJI_CATEGORIES.map((cat, index) => {
                                            const isActive = activeCategory === index;
                                            return (
                                                <TouchableOpacity key={index} onPress={() => setActiveCategory(index)} activeOpacity={0.7} style={[popupStyles.categoryTab, isActive && popupStyles.categoryTabActive]}>
                                                    <Typo size={20}>{cat.icon}</Typo>
                                                    {isActive && <Typo size={9} fontWeight="700" color={colors.primaryDark} style={popupStyles.categoryTabLabel}>{cat.label.toUpperCase()}</Typo>}
                                                </TouchableOpacity>
                                            );
                                        })}
                                    </ScrollView>
                                </View>
                            )}
                            {search.trim() ? (
                                <Typo size={11} color={colors.neutral400} fontWeight="600" style={popupStyles.resultLabel}>{filteredEmojis?.length ?? 0} RESULTS</Typo>
                            ) : (
                                <Typo size={11} color={colors.neutral400} fontWeight="600" style={popupStyles.resultLabel}>
                                    {EMOJI_CATEGORIES[activeCategory].label.toUpperCase()} {" · "} {EMOJI_CATEGORIES[activeCategory].emojis.length}
                                </Typo>
                            )}
                            <View style={popupStyles.divider} />
                            {displayEmojis.length === 0 ? (
                                <View style={popupStyles.emptyWrap}>
                                    <Typo size={40}>🔍</Typo>
                                    <Typo size={14} fontWeight="600" color={colors.neutral600}>No emoji found</Typo>
                                    <Typo size={12} color={colors.neutral400}>Try a different search</Typo>
                                </View>
                            ) : (
                                <FlatList
                                    data={displayEmojis}
                                    keyExtractor={(e, i) => `${e}-${i}`}
                                    numColumns={EMOJI_COLUMNS}
                                    showsVerticalScrollIndicator={false}
                                    contentContainerStyle={popupStyles.grid}
                                    columnWrapperStyle={popupStyles.gridRow}
                                    renderItem={({ item: emoji }) => {
                                        const isSelected = currentUserReaction === emoji;
                                        return (
                                            <TouchableOpacity onPress={() => handleSelect(emoji)} activeOpacity={0.6} style={[popupStyles.emojiCell, { width: cellSize, height: cellSize }, isSelected && popupStyles.emojiCellSelected]}>
                                                <Typo size={24}>{emoji}</Typo>
                                            </TouchableOpacity>
                                        );
                                    }}
                                />
                            )}
                        </Animated.View>
                    </TouchableWithoutFeedback>
                </Animated.View>
            </TouchableWithoutFeedback>
            </KeyboardAvoidingView>
        </Modal>
    );
};

const popupStyles = StyleSheet.create({
    overlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "flex-end" },
    sheet: {
        backgroundColor: colors.white, borderTopLeftRadius: radius._30,
        borderTopRightRadius: radius._30, borderCurve: "continuous",
        paddingBottom: verticalScale(34), height: SCREEN_HEIGHT * 0.6,
    },
    handle: {
        width: scale(36), height: verticalScale(4), borderRadius: radius.full,
        backgroundColor: colors.neutral300, alignSelf: "center",
        marginTop: verticalScale(10), marginBottom: verticalScale(4),
    },
    header: {
        flexDirection: "row", alignItems: "center", justifyContent: "space-between",
        paddingHorizontal: spacingX._20, paddingVertical: spacingY._12,
    },
    headerLeft: { flexDirection: "row", alignItems: "center", gap: spacingX._10 },
    currentBadge: {
        flexDirection: "row", alignItems: "center", gap: spacingX._5,
        backgroundColor: colors.primaryLight, paddingHorizontal: spacingX._10,
        paddingVertical: spacingY._5, borderRadius: radius.full,
        borderWidth: 1, borderColor: colors.primary,
    },
    closeBtn: {
        width: scale(30), height: scale(30), borderRadius: radius.full,
        backgroundColor: colors.neutral100, alignItems: "center", justifyContent: "center",
    },
    searchWrap: {
        flexDirection: "row", alignItems: "center", gap: spacingX._10,
        marginHorizontal: spacingX._20, marginBottom: spacingY._10,
        backgroundColor: colors.neutral100, borderRadius: radius.full,
        paddingHorizontal: spacingX._15, paddingVertical: spacingY._10,
        borderWidth: 1, borderColor: colors.neutral200,
    },
    searchInput: { flex: 1, fontSize: scale(14), color: colors.neutral800, padding: 0, margin: 0 },
    categoryRow: { marginBottom: spacingY._7 },
    categoryScroll: { paddingHorizontal: spacingX._15, gap: spacingX._5 },
    categoryTab: {
        alignItems: "center", justifyContent: "center",
        paddingHorizontal: spacingX._10, paddingVertical: spacingY._7,
        borderRadius: radius._12, minWidth: scale(44), gap: 2,
    },
    categoryTabActive: { backgroundColor: colors.primaryLight, borderWidth: 1, borderColor: colors.primary },
    categoryTabLabel: { letterSpacing: 0.3 },
    resultLabel: { paddingHorizontal: spacingX._20, marginBottom: spacingY._7, letterSpacing: 0.5 },
    divider: { height: 1, backgroundColor: colors.neutral100, marginHorizontal: spacingX._20, marginBottom: spacingY._7 },
    grid: { paddingHorizontal: spacingX._10, paddingBottom: spacingY._20 },
    gridRow: { justifyContent: "flex-start" },
    emojiCell: { width: CELL_SIZE, height: CELL_SIZE, alignItems: "center", justifyContent: "center", borderRadius: radius._10 },
    emojiCellSelected: { backgroundColor: colors.primaryLight, borderWidth: 1.5, borderColor: colors.primary },
    emptyWrap: { flex: 1, alignItems: "center", justifyContent: "center", gap: spacingY._10, paddingBottom: verticalScale(40) },
});

// ─────────────────────────────────────────────
// VOICE MESSAGE PLAYER
// ─────────────────────────────────────────────
const VoiceMessageBubble = ({
    messageId,
    voiceUrl,
    voiceDuration = 0,
    isMe,
    isEncrypted = false,
    initialTranscript = null,
}: {
    messageId?: string;
    voiceUrl: string;
    voiceDuration: number;
    isMe: boolean;
    isEncrypted?: boolean;
    initialTranscript?: string | null;
}) => {
    const [isPlaying, setIsPlaying] = useState(false);
    const [isLoading, setIsLoading] = useState(true);
    const [loadFailed, setLoadFailed] = useState(false);
    const [currentTime, setCurrentTime] = useState(0);
    const [totalDuration, setTotalDuration] = useState(voiceDuration);
    const [transcriptText, setTranscriptText] = useState<string | null>(() =>
        typeof initialTranscript === "string" && initialTranscript.trim() ? initialTranscript.trim() : null
    );
    const [isTranscribing, setIsTranscribing] = useState(false);
    const [showTranscript, setShowTranscript] = useState<boolean>(() =>
        Boolean(typeof initialTranscript === "string" && initialTranscript.trim())
    );
    const safeVoiceSource = typeof voiceUrl === "string" && voiceUrl.trim().length > 0 ? { uri: voiceUrl.trim() } : null;
    const player = useAudioPlayer(safeVoiceSource, { updateInterval: 200 });
    const status = useAudioPlayerStatus(player);
    const BARS = [3, 6, 8, 5, 10, 7, 4, 9, 6, 8, 5, 7, 10, 4, 7, 9, 5, 8, 6, 4];
    const [playbackSpeed, setPlaybackSpeed] = useState<number>(1);
    const progress = totalDuration > 0 ? currentTime / totalDuration : 0;
    const dot1 = useSharedValue(1);
    const dot2 = useSharedValue(1);
    const dot3 = useSharedValue(1);

    useEffect(() => {
        if (isEncrypted || !messageId || transcriptText) return;
        let cancelled = false;
        getCachedVoiceTranscript(messageId).then((cached) => {
            if (!cancelled && cached) {
                setTranscriptText(cached);
                setShowTranscript(true);
            }
        }).catch(() => {});
        return () => { cancelled = true; };
    }, [isEncrypted, messageId, transcriptText]);

    const handleTranscribePress = async () => {
        if (isEncrypted) {
            hapticTap("light");
            BubblyAlert.alert(
                "Encrypted Voice Note",
                "End-to-end encrypted voice notes stay strictly on-device and are never sent to server transcription."
            );
            return;
        }
        if (transcriptText) {
            hapticTap("light");
            setShowTranscript((prev) => !prev);
            return;
        }
        if (!messageId || isTranscribing) return;
        hapticTap("medium");
        setIsTranscribing(true);
        try {
            const res = await transcribeVoiceMessage(messageId);
            if (res.success) {
                const resolved = res.transcript?.trim() || (res.emptySpeech ? "No clear speech detected." : "");
                if (resolved) {
                    setTranscriptText(resolved);
                    setShowTranscript(true);
                } else {
                    BubblyAlert.alert("Transcription", "No speech could be detected in this voice note.");
                }
            } else {
                BubblyAlert.alert("Transcription Unavailable", res.msg || "Could not transcribe voice note.");
            }
        } finally {
            setIsTranscribing(false);
        }
    };

    useEffect(() => {
        let cancelled = false;
        getVoiceSpeedPref().then((saved) => {
            if (cancelled) return;
            setPlaybackSpeed(saved);
            try {
                if (player && (player as any).setPlaybackRate) (player as any).setPlaybackRate(saved);
                else if (player && 'playbackRate' in player) (player as any).playbackRate = saved;
            } catch {}
        }).catch(() => {});
        return () => {
            cancelled = true;
        };
    }, []);

    const handleToggleSpeed = () => {
        const nextSpeed = playbackSpeed === 1 ? 1.5 : playbackSpeed === 1.5 ? 2 : 1;
        setPlaybackSpeed(nextSpeed);
        saveVoiceSpeedPref(nextSpeed);
        try {
            if (player && (player as any).setPlaybackRate) {
                (player as any).setPlaybackRate(nextSpeed);
            } else if (player && 'playbackRate' in player) {
                (player as any).playbackRate = nextSpeed;
            }
        } catch {}
    };

    const handleSeekDelta = async (deltaSec: number) => {
        try {
            hapticTap("light");
            const clamped = Math.max(0, Math.min(totalDuration || 0, currentTime + deltaSec));
            setCurrentTime(clamped);
            if (player && (player as any).seekTo) {
                await (player as any).seekTo(clamped);
            }
        } catch {}
    };

    useEffect(() => {
        setIsPlaying(Boolean(status?.playing));
        setIsLoading(!status?.isLoaded && !loadFailed && Boolean(safeVoiceSource));
        if (status?.isLoaded) {
            setLoadFailed(false);
            setCurrentTime(Math.max(0, status.currentTime || 0));
            if (status.duration > 0) setTotalDuration(Math.floor(status.duration));
        }
        if (status?.didJustFinish) { setIsPlaying(false); setCurrentTime(0); }
    }, [status?.playing, status?.isLoaded, status?.currentTime, status?.duration, status?.didJustFinish, loadFailed, safeVoiceSource]);

    useEffect(() => {
        if (status?.isLoaded || !safeVoiceSource) return;
        const timer = setTimeout(() => {
            setLoadFailed(true);
            setIsLoading(false);
        }, 8000);
        return () => clearTimeout(timer);
    }, [voiceUrl, status?.isLoaded, safeVoiceSource]);

    useEffect(() => {
        if (isPlaying) {
            dot1.value = withRepeat(withTiming(1.8, { duration: 400 }), -1, true);
            dot2.value = withRepeat(withTiming(1.8, { duration: 500 }), -1, true);
            dot3.value = withRepeat(withTiming(1.8, { duration: 600 }), -1, true);
        } else {
            dot1.value = withTiming(1); dot2.value = withTiming(1); dot3.value = withTiming(1);
        }
    }, [isPlaying]);

    const dot1Style = useAnimatedStyle(() => ({ transform: [{ scaleY: dot1.value }] }));
    const dot2Style = useAnimatedStyle(() => ({ transform: [{ scaleY: dot2.value }] }));
    const dot3Style = useAnimatedStyle(() => ({ transform: [{ scaleY: dot3.value }] }));

    useEffect(() => {
        return () => {
            try {
                if (player && (player as any).playing) {
                    player.pause();
                }
            } catch {}
        };
    }, []);

    const handlePlayPause = async () => {
        try {
            if (!safeVoiceSource || !player) return;
            if (isPlaying) { player.pause(); setIsPlaying(false); return; }
            setIsLoading(!player.isLoaded);
            await setAudioModeAsync({ playsInSilentMode: true }).catch(() => {});
            if (status?.didJustFinish || (totalDuration > 0 && currentTime >= totalDuration - 0.2)) {
                try { await (player as any).seekTo?.(0); } catch {}
                setCurrentTime(0);
            }
            player.play();
            setIsLoading(false); setIsPlaying(true);
        } catch (error) {
            console.log("Voice playback error:", error);
            setIsLoading(false); setIsPlaying(false);
        }
    };

    const handleSeekTo = async (index: number) => {
        try {
            const barProgress = index / BARS.length;
            const targetTime = barProgress * totalDuration;
            setCurrentTime(targetTime);
            if (player && (player as any).seekTo) {
                await (player as any).seekTo(targetTime);
            }
        } catch (_) {}
    };

    const activeColor = isMe ? colors.neutral700 : colors.primary;
    const inactiveColor = isMe ? "rgba(0,0,0,0.2)" : colors.neutral300;
    const pillBg = isMe ? "rgba(0,0,0,0.08)" : colors.neutral200;

    return (
        <View style={{ gap: verticalScale(6) }}>
            <View style={voiceStyles.container}>
                <TouchableOpacity onPress={handlePlayPause} activeOpacity={0.7} style={[voiceStyles.playBtn, { backgroundColor: activeColor }]}>
                    {isLoading ? (
                        <View style={voiceStyles.loadingDots}>
                            {[dot1Style, dot2Style, dot3Style].map((style, i) => (
                                <Animated.View key={i} style={[voiceStyles.loadingDot, { backgroundColor: colors.white }, style]} />
                            ))}
                        </View>
                    ) : isPlaying ? (
                        <Icons.Pause size={verticalScale(16)} color={colors.white} weight="fill" />
                    ) : (
                        <Icons.Play size={verticalScale(16)} color={colors.white} weight="fill" />
                    )}
                </TouchableOpacity>
                <View style={voiceStyles.rightSection}>
                    <View style={voiceStyles.waveform}>
                        {BARS.map((height, index) => {
                            const barProgress = index / BARS.length;
                            const isActive = barProgress <= progress;
                            return (
                                <TouchableOpacity
                                    key={index}
                                    onPress={() => handleSeekTo(index)}
                                    activeOpacity={0.6}
                                    hitSlop={{ top: 10, bottom: 10, left: 1, right: 1 }}
                                >
                                    <View style={[voiceStyles.bar, { height: verticalScale(height), backgroundColor: isActive ? activeColor : inactiveColor }]} />
                                </TouchableOpacity>
                            );
                        })}
                    </View>
                    <View style={voiceStyles.metaRow}>
                        <Typo size={10} fontWeight="500" color={isMe ? colors.neutral600 : colors.neutral500}>
                            {isPlaying || currentTime > 0 ? `${formatDuration(currentTime)} / ${formatDuration(totalDuration)}` : formatDuration(totalDuration)}
                        </Typo>
                        <View style={voiceStyles.metaActions}>
                            <TouchableOpacity onPress={() => handleSeekDelta(-5)} activeOpacity={0.7} style={[voiceStyles.speedBtn, { backgroundColor: pillBg }]}>
                                <Typo size={9} fontWeight="700" color={colors.neutral800}>-5s</Typo>
                            </TouchableOpacity>
                            <TouchableOpacity onPress={() => handleSeekDelta(5)} activeOpacity={0.7} style={[voiceStyles.speedBtn, { backgroundColor: pillBg }]}>
                                <Typo size={9} fontWeight="700" color={colors.neutral800}>+5s</Typo>
                            </TouchableOpacity>
                            <TouchableOpacity onPress={handleToggleSpeed} activeOpacity={0.7} style={[voiceStyles.speedBtn, { backgroundColor: pillBg }]}>
                                <Typo size={9} fontWeight="700" color={colors.neutral800}>{playbackSpeed}x</Typo>
                            </TouchableOpacity>
                            {isEncrypted ? (
                                <TouchableOpacity
                                    onPress={handleTranscribePress}
                                    activeOpacity={0.7}
                                    style={[voiceStyles.speedBtn, { backgroundColor: pillBg, flexDirection: "row", alignItems: "center", gap: 3 }]}
                                >
                                    <Icons.LockSimple size={9} color={colors.neutral600} weight="bold" />
                                    <Typo size={8.5} fontWeight="700" color={colors.neutral600}>E2EE</Typo>
                                </TouchableOpacity>
                            ) : messageId ? (
                                <TouchableOpacity
                                    onPress={handleTranscribePress}
                                    activeOpacity={0.7}
                                    disabled={isTranscribing}
                                    style={[voiceStyles.speedBtn, { backgroundColor: pillBg, flexDirection: "row", alignItems: "center", gap: 3 }]}
                                >
                                    {isTranscribing ? (
                                        <ActivityIndicator size={9} color={colors.primaryDark} />
                                    ) : (
                                        <Icons.TextAa size={9.5} color={colors.primaryDark} weight="bold" />
                                    )}
                                    <Typo size={8.5} fontWeight="700" color={colors.primaryDark}>
                                        {transcriptText ? (showTranscript ? "Hide" : "Text") : "Transcribe"}
                                    </Typo>
                                </TouchableOpacity>
                            ) : null}
                        </View>
                    </View>
                </View>
            </View>
            {!isEncrypted && showTranscript && transcriptText ? (
                <View style={voiceStyles.transcriptBox}>
                    <Typo size={11.5} color={colors.neutral800} style={{ lineHeight: 16 }}>
                        {transcriptText}
                    </Typo>
                </View>
            ) : null}
        </View>
    );
};

// ─────────────────────────────────────────────
// LINK PREVIEW CARD (Feature 8)
// ─────────────────────────────────────────────
const LinkPreviewCard = ({ url }: { url: string }) => {
    const domain = useMemo(() => {
        try {
            const clean = url.startsWith("http") ? url : `https://${url}`;
            const parsed = new URL(clean);
            return parsed.hostname.replace(/^www\./, "");
        } catch {
            return url;
        }
    }, [url]);

    const handlePress = () => {
        const fullUrl = url.startsWith("http") ? url : `https://${url}`;
        Linking.canOpenURL(fullUrl).then(ok => { if (ok) Linking.openURL(fullUrl); }).catch(() => {});
    };

    return (
        <TouchableOpacity onPress={handlePress} activeOpacity={0.8} style={previewCardStyles.container}>
            <View style={previewCardStyles.iconWrap}>
                <Icons.GlobeHemisphereWest size={16} color={colors.neutral700} weight="regular" />
            </View>
            <View style={previewCardStyles.textWrap}>
                <Typo size={12} fontWeight="700" color={colors.neutral900} textProps={{ numberOfLines: 1 }}>{domain}</Typo>
                <Typo size={11} color={colors.neutral500} textProps={{ numberOfLines: 1 }}>{url}</Typo>
            </View>
            <Icons.ArrowUpRight size={14} color={colors.neutral500} weight="bold" />
        </TouchableOpacity>
    );
};

const previewCardStyles = StyleSheet.create({
    container: {
        flexDirection: "row",
        alignItems: "center",
        gap: spacingX._8,
        backgroundColor: "rgba(0,0,0,0.04)",
        borderRadius: radius._10,
        paddingHorizontal: spacingX._10,
        paddingVertical: spacingY._7,
        marginTop: spacingY._5,
        borderWidth: 1,
        borderColor: "rgba(0,0,0,0.06)",
    },
    iconWrap: {
        width: scale(26),
        height: scale(26),
        borderRadius: radius._6,
        backgroundColor: colors.white,
        alignItems: "center",
        justifyContent: "center",
    },
    textWrap: {
        flex: 1,
        gap: 1,
    },
});

// ─────────────────────────────────────────────
// VIEW ONCE PHOTO BUBBLE (Feature 7)
// ─────────────────────────────────────────────
const ViewOnceBubble = ({
    isOpened,
    isMe,
    onPress,
}: {
    isOpened: boolean;
    isMe: boolean;
    onPress: () => void;
}) => {
    if (isOpened) {
        return (
            <View style={[viewOnceStyles.container, isMe ? viewOnceStyles.myBubble : viewOnceStyles.theirBubble, viewOnceStyles.opened]}>
                <Icons.CircleDashed size={verticalScale(18)} color={colors.neutral400} weight="bold" />
                <Typo size={14} fontWeight="600" color={colors.neutral400} style={{ fontStyle: "italic" }}>
                    Opened Photo
                </Typo>
            </View>
        );
    }

    return (
        <TouchableOpacity onPress={onPress} activeOpacity={0.8} style={[viewOnceStyles.container, isMe ? viewOnceStyles.myBubble : viewOnceStyles.theirBubble]}>
            <View style={viewOnceStyles.badge}>
                <Typo size={12} fontWeight="800" color={colors.primaryDark}>①</Typo>
            </View>
            <Typo size={14} fontWeight="700" color={colors.neutral900}>
                View Once Photo
            </Typo>
        </TouchableOpacity>
    );
};

const viewOnceStyles = StyleSheet.create({
    container: {
        flexDirection: "row",
        alignItems: "center",
        gap: spacingX._10,
        paddingHorizontal: spacingX._15,
        paddingVertical: spacingY._12,
        borderRadius: radius._12,
        minWidth: scale(160),
    },
    myBubble: {
        backgroundColor: "rgba(0,0,0,0.06)",
    },
    theirBubble: {
        backgroundColor: "rgba(0,0,0,0.06)",
    },
    opened: {
        opacity: 0.65,
    },
    badge: {
        width: scale(26),
        height: scale(26),
        borderRadius: radius.full,
        backgroundColor: colors.primaryLight,
        borderWidth: 1.5,
        borderColor: colors.primaryDark,
        alignItems: "center",
        justifyContent: "center",
    },
});

const voiceStyles = StyleSheet.create({
    container: { flexDirection: "row", alignItems: "center", gap: spacingX._10, minWidth: scale(170), maxWidth: "100%", paddingVertical: 2 },
    playBtn: {
        width: scale(38),
        height: scale(38),
        borderRadius: radius.full,
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
        shadowColor: colors.primary,
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.25,
        shadowRadius: 4,
        elevation: 3,
    },
    loadingDots: { flexDirection: "row", alignItems: "center", gap: 2 },
    loadingDot: { width: 4, height: 4, borderRadius: 2 },
    rightSection: { flex: 1, minWidth: 0, gap: verticalScale(5) },
    waveform: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", height: verticalScale(22), width: "100%" },
    bar: { width: 2.5, borderRadius: radius.full },
    metaRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: scale(6) },
    metaActions: { flexDirection: "row", alignItems: "center", gap: scale(4), flexShrink: 1 },
    speedBtn: { paddingHorizontal: spacingX._6, paddingVertical: verticalScale(2), borderRadius: radius.full },
    transcriptBox: {
        backgroundColor: "rgba(255,255,255,0.72)",
        borderRadius: radius._10,
        paddingHorizontal: scale(10),
        paddingVertical: verticalScale(6),
        borderWidth: 1,
        borderColor: "rgba(0,0,0,0.06)",
    },
});

const CallMessageBubble = ({
    kind,
    status,
    duration = 0,
    isMe,
    formattedTime,
}: {
    kind: "voice" | "video";
    status: string;
    duration?: number;
    isMe: boolean;
    formattedTime?: string;
}) => {
    const isVideo = kind === "video";
    const isMissed =
        status === "missed" ||
        status === "rejected" ||
        status === "failed";

    const iconColor = isMissed
        ? colors.rose
        : colors.green;

    const formatCallDuration = (seconds: number) => {
        const m = Math.floor(seconds / 60);
        const s = seconds % 60;

        return `${m}:${s.toString().padStart(2, "0")}`;
    };

    let title = "";

    if (status === "missed") {
        title = `Missed ${isVideo ? "video" : "voice"} call`;
    } else if (status === "rejected") {
        title = `Declined ${isVideo ? "video" : "voice"} call`;
    } else if (status === "failed") {
        title = `${isVideo ? "Video" : "Voice"} call failed`;
    } else {
        title = isVideo
            ? "Video call"
            : "Voice call";
    }

    return (
        <View
            style={[
                callMessageBubbleStyles.callBubble,
                isMe
                    ? callMessageBubbleStyles.callBubbleMe
                    : callMessageBubbleStyles.callBubbleOther,
            ]}
        >
            <View
                style={[
                    callMessageBubbleStyles.callIcon,
                    {
                        backgroundColor:
                            `${iconColor}22`,
                    },
                ]}
            >
                {isVideo ? (
                    <Icons.VideoCamera
                        size={22}
                        color={iconColor}
                        weight="fill"
                    />
                ) : (
                    <Icons.Phone
                        size={22}
                        color={iconColor}
                        weight="fill"
                    />
                )}
            </View>

            <View style={callMessageBubbleStyles.callInfo}>
                <Typo
                    size={15}
                    color={colors.white}
                    fontWeight="700"
                >
                    {title}
                </Typo>

                <View style={callMessageBubbleStyles.metaRow}>
                    <Typo
                        size={12}
                        color="rgba(255,255,255,0.65)"
                    >
                        {isMissed
                            ? status === "missed"
                                ? "Missed call"
                                : status === "rejected"
                                    ? "Declined"
                                    : "Failed"
                            : duration > 0
                                ? formatCallDuration(duration)
                                : "Connected"}
                    </Typo>
                    {formattedTime ? (
                        <>
                            <View style={callMessageBubbleStyles.metaDot} />
                            <Typo
                                size={12}
                                color="rgba(255,255,255,0.5)"
                            >
                                {formattedTime}
                            </Typo>
                        </>
                    ) : null}
                </View>
            </View>
        </View>
    );
};

const callMessageBubbleStyles = StyleSheet.create({
    callBubble: {
        flexDirection: "row",
        alignItems: "center",
        minWidth: 210,
        paddingHorizontal: spacingX._15,
        paddingVertical: spacingY._12,
        borderRadius: radius._15,
    },

    callBubbleMe: {
        backgroundColor: "#3F3A12",
    },

    callBubbleOther: {
        backgroundColor: "#242424",
    },

    callIcon: {
        width: 44,
        height: 44,
        borderRadius: radius.full,
        alignItems: "center",
        justifyContent: "center",
        marginRight: spacingX._12,
    },

    callInfo: {
        flex: 1,
        gap: spacingY._5,
    },

    metaRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: spacingX._7,
    },

    metaDot: {
        width: 3,
        height: 3,
        borderRadius: radius.full,
        backgroundColor: "rgba(255,255,255,0.35)",
    },
});

// ─────────────────────────────────────────────
// FILE BUBBLE
// ─────────────────────────────────────────────
const FileBubble = ({ meta, isMe }: { meta: AttachmentMetaProps; isMe: boolean }) => {
    const handleOpen = async () => {
        if (!meta?.url || !isSafeExternalUrl(meta.url)) {
            BubblyAlert.alert("Unsafe Link", "This file link cannot be opened.");
            return;
        }
        try {
            const supported = await Linking.canOpenURL(meta.url);
            if (supported) await Linking.openURL(meta.url);
            else BubblyAlert.alert("Cannot open", "No app found to open this file type.");
        } catch { BubblyAlert.alert("Error", "Could not open the file."); }
    };

    return (
        <TouchableOpacity onPress={handleOpen} activeOpacity={0.75} style={[fileBubbleStyles.container, isMe ? fileBubbleStyles.myContainer : fileBubbleStyles.theirContainer]}>
            <View style={[fileBubbleStyles.iconWrap, { backgroundColor: isMe ? "rgba(0,0,0,0.06)" : colors.neutral100 }]}>
                <Typo size={26}>{getFileIcon(meta.mimeType)}</Typo>
            </View>
            <View style={fileBubbleStyles.info}>
                <Typo size={13} fontWeight="600" color={colors.neutral900} textProps={{ numberOfLines: 2 }}>{meta.name}</Typo>
                <Typo size={11} color={colors.neutral500} fontWeight="400">{formatFileSize(meta.size)}</Typo>
            </View>
            <View style={fileBubbleStyles.arrowWrap}>
                <Icons.ArrowSquareOut size={verticalScale(18)} color={isMe ? colors.neutral600 : colors.neutral500} weight="regular" />
            </View>
        </TouchableOpacity>
    );
};

const fileBubbleStyles = StyleSheet.create({
    container: { flexDirection: "row", alignItems: "center", gap: spacingX._10, borderRadius: radius._12, padding: spacingX._12, minWidth: scale(170), maxWidth: "100%", borderWidth: 1 },
    myContainer: { backgroundColor: "rgba(0,0,0,0.04)", borderColor: "rgba(0,0,0,0.08)" },
    theirContainer: { backgroundColor: colors.white, borderColor: colors.neutral200 },
    iconWrap: { width: scale(44), height: scale(44), borderRadius: radius._10, alignItems: "center", justifyContent: "center", flexShrink: 0, borderWidth: 1, borderColor: colors.neutral200 },
    info: { flex: 1, minWidth: 0, gap: 3 },
    arrowWrap: { flexShrink: 0 },
});

// ─────────────────────────────────────────────
// POLL VOTER MODAL (Feature 8)
// ─────────────────────────────────────────────
const PollVoterModal = ({
    visible,
    poll,
    onClose,
}: {
    visible: boolean;
    poll: PollProps;
    onClose: () => void;
}) => {
    const insets = useSafeAreaInsets();
    return (
        <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
            <TouchableWithoutFeedback onPress={onClose}>
                <View style={pollVoterStyles.overlay}>
                    <TouchableWithoutFeedback>
                        <Animated.View
                            entering={FadeInUp.duration(260).springify()}
                            style={[pollVoterStyles.sheet, { paddingBottom: Math.max(insets.bottom, spacingY._20) + spacingY._8 }]}
                        >
                            <View style={pollVoterStyles.handle} />
                            <View style={pollVoterStyles.header}>
                                <View style={{ flex: 1, minWidth: 0, gap: 2, marginRight: spacingX._8 }}>
                                    <Typo size={17} fontWeight="800" color={colors.neutral900}>Poll Breakdown</Typo>
                                    <Typo size={12} color={colors.neutral500} textProps={{ numberOfLines: 1 }}>{poll.question}</Typo>
                                </View>
                                <TouchableOpacity onPress={onClose} style={pollVoterStyles.closeBtn} activeOpacity={0.7}>
                                    <Icons.X size={16} color={colors.neutral600} weight="bold" />
                                </TouchableOpacity>
                            </View>

                            {poll.isAnonymous ? (
                                <View style={pollVoterStyles.anonBox}>
                                    <Icons.ShieldCheck size={32} color={colors.primaryDark} weight="fill" />
                                    <Typo size={14} fontWeight="700" color={colors.neutral900}>Anonymous Voting</Typo>
                                    <Typo size={12} color={colors.neutral500} style={{ textAlign: "center" }}>
                                        Voters cannot be displayed because this poll was configured as anonymous.
                                    </Typo>
                                </View>
                            ) : (
                                <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={pollVoterStyles.scroll}>
                                    {poll.options.map((opt) => (
                                        <View key={opt.id} style={pollVoterStyles.optionSection}>
                                            <View style={pollVoterStyles.optionHeader}>
                                                <Typo size={14} fontWeight="700" color={colors.neutral900} style={{ flex: 1, minWidth: 0 }}>{opt.text}</Typo>
                                                <View style={pollVoterStyles.countPill}>
                                                    <Typo size={11} fontWeight="800" color={colors.primaryDark}>{opt.votes.length} votes</Typo>
                                                </View>
                                            </View>
                                            {opt.votes.length === 0 ? (
                                                <Typo size={12} color={colors.neutral400} style={{ fontStyle: "italic", marginLeft: 4 }}>No votes yet</Typo>
                                            ) : (
                                                <View style={pollVoterStyles.voterList}>
                                                    {opt.votes.map((vote) => (
                                                        <View key={vote.userId} style={pollVoterStyles.voterRow}>
                                                            <View style={pollVoterStyles.voterAvatarPlaceholder}>
                                                                <Typo size={11} fontWeight="800" color={colors.primaryDark}>
                                                                    {(vote.userName || "U")[0].toUpperCase()}
                                                                </Typo>
                                                            </View>
                                                            <Typo size={13} fontWeight="600" color={colors.neutral800}>{vote.userName}</Typo>
                                                        </View>
                                                    ))}
                                                </View>
                                            )}
                                        </View>
                                    ))}
                                </ScrollView>
                            )}
                        </Animated.View>
                    </TouchableWithoutFeedback>
                </View>
            </TouchableWithoutFeedback>
        </Modal>
    );
};

const pollVoterStyles = StyleSheet.create({
    overlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.45)", justifyContent: "flex-end" },
    sheet: { backgroundColor: colors.white, borderTopLeftRadius: radius._30, borderTopRightRadius: radius._30, paddingHorizontal: spacingX._20, paddingTop: verticalScale(12), paddingBottom: verticalScale(34), maxHeight: "80%" },
    handle: { width: scale(36), height: verticalScale(4), borderRadius: radius.full, backgroundColor: colors.neutral300, alignSelf: "center", marginBottom: verticalScale(12) },
    header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: verticalScale(16), paddingBottom: verticalScale(10), borderBottomWidth: 1, borderBottomColor: colors.neutral100 },
    closeBtn: { width: scale(32), height: scale(32), borderRadius: radius.full, backgroundColor: colors.neutral100, alignItems: "center", justifyContent: "center" },
    anonBox: { alignItems: "center", justifyContent: "center", paddingVertical: verticalScale(36), gap: verticalScale(8) },
    scroll: { gap: verticalScale(14), paddingBottom: verticalScale(10) },
    optionSection: { backgroundColor: colors.neutral50, borderRadius: radius._15, padding: spacingX._12, borderWidth: 1, borderColor: colors.neutral200 },
    optionHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: scale(8), marginBottom: verticalScale(8) },
    countPill: { backgroundColor: colors.primaryLight, paddingHorizontal: scale(8), paddingVertical: verticalScale(2), borderRadius: radius.full, flexShrink: 0 },
    voterList: { gap: verticalScale(6) },
    voterRow: { flexDirection: "row", alignItems: "center", gap: scale(8), paddingVertical: verticalScale(3) },
    voterAvatarPlaceholder: { width: scale(24), height: scale(24), borderRadius: radius.full, backgroundColor: colors.primaryLight, alignItems: "center", justifyContent: "center" },
});

// ─────────────────────────────────────────────
// POLL BUBBLE
// ─────────────────────────────────────────────
const PollBubble = ({
    messageId,
    conversationId,
    poll,
    isMe,
    currentUserId,
    senderName,
    formattedTime,
}: {
    messageId: string;
    conversationId: string;
    poll: PollProps;
    isMe: boolean;
    currentUserId: string;
    senderName?: string;
    formattedTime?: string;
}) => {
    const [, setTick] = useState(0);
    const [showVoterModal, setShowVoterModal] = useState(false);

    useEffect(() => {
        if (!poll.endsAt || poll.isClosed) return;
        const endMs = new Date(poll.endsAt).getTime();
        if (Number.isNaN(endMs) || Date.now() >= endMs) return;

        const interval = setInterval(() => {
            setTick(value => value + 1);
            if (Date.now() >= endMs) {
                clearInterval(interval);
            }
        }, 1000);

        return () => clearInterval(interval);
    }, [poll.endsAt, poll.isClosed]);

    const totalVotes = poll.options.reduce(
        (sum, option) => sum + option.votes.length,
        0
    );

    const myVotedOptionIds = poll.options
        .filter(option =>
            option.votes.some(
                vote => String(vote.userId) === String(currentUserId)
            )
        )
        .map(option => option.id);

    const isPollEnded =
        poll.isClosed ||
        (poll.endsAt ? new Date() >= new Date(poll.endsAt) : false);

    const maxVotes = Math.max(
        ...poll.options.map(option => option.votes.length),
        0
    );

    const remainingLabel = (() => {
        if (poll.isClosed) return "Poll closed";
        if (!poll.endsAt) return "No end time";

        const diff = new Date(poll.endsAt).getTime() - Date.now();
        if (diff <= 0) return "Voting ended";

        const totalSeconds = Math.floor(diff / 1000);
        const days = Math.floor(totalSeconds / 86400);
        const hours = Math.floor((totalSeconds % 86400) / 3600);
        const minutes = Math.floor((totalSeconds % 3600) / 60);
        const seconds = totalSeconds % 60;

        if (days > 0) return `${days}d ${hours}h left`;
        if (hours > 0) return `${hours}h ${minutes}m left`;
        if (minutes > 0) return `${minutes}m ${seconds}s left`;
        return `${seconds}s left`;
    })();

    const handleVote = (optionId: string) => {
        if (isPollEnded) return;

        votePoll({
            messageId,
            conversationId,
            optionId,
        });
    };

    const handleClose = () => {
        BubblyAlert.alert(
            "Close Poll",
            "Are you sure? No more votes will be accepted.",
            [
                { text: "Cancel", style: "cancel" },
                {
                    text: "Close Poll",
                    style: "destructive",
                    onPress: () =>
                        closePoll({
                            messageId,
                            conversationId,
                        }),
                },
            ]
        );
    };

    return (
        <Animated.View
            entering={FadeInUp.duration(220)}
            style={pollStyles.card}
        >
            {/* ── Top identity row ── */}
            <View style={pollStyles.topRow}>
                <View style={pollStyles.pollBadge}>
                    <Icons.ChartBar
                        size={verticalScale(16)}
                        color={colors.primaryDark}
                        weight="fill"
                    />
                </View>

                <View style={pollStyles.topText}>
                    <View style={pollStyles.titleRow}>
                        <Typo
                            size={12}
                            fontWeight="800"
                            color={colors.neutral900}
                        >
                            POLL
                        </Typo>

                        <View
                            style={[
                                pollStyles.statusDot,
                                isPollEnded
                                    ? pollStyles.statusClosed
                                    : pollStyles.statusLive,
                            ]}
                        />

                        <Typo
                            size={10}
                            fontWeight="700"
                            color={
                                isPollEnded
                                    ? colors.neutral500
                                    : colors.green
                            }
                        >
                            {isPollEnded ? "CLOSED" : "LIVE"}
                        </Typo>
                    </View>

                    {senderName && (
                        <Typo
                            size={10}
                            color={colors.neutral500}
                            fontWeight="500"
                            textProps={{ numberOfLines: 1 }}
                        >
                            {isMe ? "You" : senderName}
                        </Typo>
                    )}
                </View>

                <View style={pollStyles.headerChartBadge}>
                    <Icons.ChartPieSlice
                        size={verticalScale(15)}
                        color={colors.primaryDark}
                        weight="duotone"
                    />
                </View>
            </View>

            {/* ── Question ── */}
            <View style={pollStyles.questionCard}>
                <Typo
                    size={17}
                    fontWeight="800"
                    color={colors.neutral900}
                    style={pollStyles.question}
                >
                    {poll.question}
                </Typo>

                <View style={pollStyles.metaRow}>
                    <View style={pollStyles.metaItem}>
                        <Icons.UsersThree
                            size={verticalScale(12)}
                            color={colors.neutral500}
                        />
                        <Typo
                            size={10}
                            color={colors.neutral500}
                            fontWeight="600"
                        >
                            {totalVotes} {totalVotes === 1 ? "vote" : "votes"}
                        </Typo>
                    </View>

                    <View style={pollStyles.metaDivider} />

                    <View style={pollStyles.metaItem}>
                        <Icons.Timer
                            size={verticalScale(12)}
                            color={
                                isPollEnded
                                    ? colors.neutral500
                                    : colors.primaryDark
                            }
                        />
                        <Typo
                            size={10}
                            color={
                                isPollEnded
                                    ? colors.neutral500
                                    : colors.primaryDark
                            }
                            fontWeight="700"
                        >
                            {remainingLabel}
                        </Typo>
                    </View>
                </View>

                <View style={pollStyles.chipRow}>
                    <View style={pollStyles.chip}>
                        <Icons.CheckCircle
                            size={verticalScale(11)}
                            color={colors.primaryDark}
                            weight="fill"
                        />
                        <Typo
                            size={9}
                            color={colors.primaryDark}
                            fontWeight="700"
                        >
                            {poll.allowMultiple ? "MULTIPLE CHOICE" : "ONE CHOICE"}
                        </Typo>
                    </View>

                    {poll.isAnonymous && (
                        <View style={pollStyles.chipMuted}>
                            <Icons.LockSimple
                                size={verticalScale(11)}
                                color={colors.neutral600}
                            />
                            <Typo
                                size={9}
                                color={colors.neutral600}
                                fontWeight="700"
                            >
                                ANONYMOUS
                            </Typo>
                        </View>
                    )}
                </View>
            </View>

            {/* ── Options ── */}
            <View style={pollStyles.options}>
                {poll.options.map((option, index) => {
                    const voteCount = option.votes.length;
                    const percentage =
                        totalVotes > 0
                            ? Math.round((voteCount / totalVotes) * 100)
                            : 0;
                    const isVoted = myVotedOptionIds.includes(option.id);
                    const isWinner =
                        isPollEnded &&
                        voteCount === maxVotes &&
                        voteCount > 0;
                    const showResults =
                        myVotedOptionIds.length > 0 || isPollEnded;

                    return (
                        <TouchableOpacity
                            key={option.id}
                            onPress={() => handleVote(option.id)}
                            activeOpacity={isPollEnded ? 1 : 0.8}
                            style={[
                                pollStyles.option,
                                isVoted && pollStyles.optionVoted,
                                isWinner && pollStyles.optionWinner,
                            ]}
                        >
                            {showResults && (
                                <View
                                    style={[
                                        pollStyles.progress,
                                        {
                                            width: `${percentage}%`,
                                            backgroundColor: isVoted
                                                ? colors.primary
                                                : colors.neutral300,
                                        },
                                    ]}
                                />
                            )}

                            <View style={pollStyles.optionContent}>
                                <View style={pollStyles.optionLeft}>
                                    <View
                                        style={[
                                            pollStyles.radio,
                                            isVoted && pollStyles.radioActive,
                                        ]}
                                    >
                                        {isVoted && (
                                            <Icons.Check
                                                size={10}
                                                color={colors.white}
                                                weight="bold"
                                            />
                                        )}
                                    </View>

                                    <View style={pollStyles.optionTextWrap}>
                                        <Typo
                                            size={14}
                                            fontWeight={
                                                isVoted ? "800" : "600"
                                            }
                                            color={colors.neutral900}
                                            style={pollStyles.optionText}
                                        >
                                            {option.text}
                                        </Typo>

                                        {showResults && (
                                            <Typo
                                                size={10}
                                                color={colors.neutral500}
                                                fontWeight="500"
                                            >
                                                {voteCount} {voteCount === 1 ? "vote" : "votes"}
                                            </Typo>
                                        )}
                                    </View>

                                    {isWinner && (
                                        <View style={pollStyles.winnerBadge}>
                                            <Icons.Trophy
                                                size={verticalScale(13)}
                                                color={colors.primaryDark}
                                                weight="fill"
                                            />
                                        </View>
                                    )}
                                </View>

                                {showResults && (
                                    <Typo
                                        size={14}
                                        fontWeight="800"
                                        color={
                                            isVoted
                                                ? colors.primaryDark
                                                : colors.neutral600
                                        }
                                    >
                                        {percentage}%
                                    </Typo>
                                )}
                            </View>
                        </TouchableOpacity>
                    );
                })}
            </View>

            {/* ── Bottom row ── */}
            <View style={pollStyles.bottomRow}>
                <View style={pollStyles.bottomInfo}>
                    <Icons.ChartBar
                        size={verticalScale(12)}
                        color={colors.neutral400}
                    />
                    <Typo
                        size={10}
                        color={colors.neutral500}
                        fontWeight="600"
                    >
                        {totalVotes} {totalVotes === 1 ? "response" : "responses"}
                    </Typo>

                    {myVotedOptionIds.length > 0 && !isPollEnded && (
                        <>
                            <View style={pollStyles.bottomDot} />
                            <Typo
                                size={10}
                                color={colors.primaryDark}
                                fontWeight="700"
                            >
                                You voted
                            </Typo>
                        </>
                    )}
                </View>

                <TouchableOpacity
                    onPress={() => setShowVoterModal(true)}
                    activeOpacity={0.75}
                    style={pollStyles.viewVotesBtn}
                >
                    <Icons.UsersThree
                        size={verticalScale(12)}
                        color={colors.primaryDark}
                        weight="bold"
                    />
                    <Typo
                        size={10}
                        fontWeight="700"
                        color={colors.primaryDark}
                    >
                        View Votes
                    </Typo>
                </TouchableOpacity>

                {isMe && !isPollEnded ? (
                    <TouchableOpacity
                        onPress={handleClose}
                        activeOpacity={0.75}
                        style={pollStyles.closeButton}
                    >
                        <Icons.LockKey
                            size={verticalScale(12)}
                            color={colors.rose}
                            weight="bold"
                        />
                        <Typo
                            size={10}
                            fontWeight="700"
                            color={colors.rose}
                        >
                            Close
                        </Typo>
                    </TouchableOpacity>
                ) : isPollEnded ? (
                    <View style={pollStyles.closedPill}>
                        <Icons.LockSimple
                            size={verticalScale(11)}
                            color={colors.neutral500}
                        />
                        <Typo
                            size={9}
                            fontWeight="700"
                            color={colors.neutral500}
                        >
                            CLOSED
                        </Typo>
                    </View>
                ) : null}
            </View>

            {formattedTime && (
                <Typo
                    size={9}
                    color={colors.neutral400}
                    fontWeight="500"
                    style={pollStyles.time}
                >
                    {formattedTime}
                </Typo>
            )}

            {/* ── Poll Voter Breakdown Modal (Feature 8) ── */}
            <PollVoterModal
                visible={showVoterModal}
                poll={poll}
                onClose={() => setShowVoterModal(false)}
            />
        </Animated.View>
    );
};

const pollStyles = StyleSheet.create({
    card: {
        width: "100%",
        maxWidth: scale(295),
        minWidth: scale(235),
        backgroundColor: colors.white,
        borderRadius: radius._20,
        borderWidth: 1,
        borderColor: colors.neutral200,
        padding: spacingX._12,
        gap: spacingY._10,
        shadowColor: colors.black,
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.08,
        shadowRadius: 12,
        elevation: 3,
    },
    topRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: spacingX._10,
    },
    pollBadge: {
        width: scale(38),
        height: scale(38),
        borderRadius: radius._12,
        backgroundColor: colors.primaryLight,
        alignItems: "center",
        justifyContent: "center",
    },
    topText: {
        flex: 1,
        gap: 2,
    },
    titleRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: spacingX._5,
    },
    statusDot: {
        width: scale(6),
        height: scale(6),
        borderRadius: radius.full,
    },
    statusLive: {
        backgroundColor: colors.green,
    },
    statusClosed: {
        backgroundColor: colors.neutral400,
    },
    headerChartBadge: {
        width: scale(30),
        height: scale(30),
        borderRadius: radius.full,
        backgroundColor: colors.neutral50,
        alignItems: "center",
        justifyContent: "center",
        borderWidth: 1,
        borderColor: colors.neutral200,
    },
    questionCard: {
        backgroundColor: colors.neutral50,
        borderRadius: radius._15,
        borderWidth: 1,
        borderColor: colors.neutral100,
        padding: spacingX._12,
        gap: spacingY._7,
    },
    question: {
        lineHeight: verticalScale(24),
    },
    metaRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: spacingX._7,
    },
    metaItem: {
        flexDirection: "row",
        alignItems: "center",
        gap: spacingX._5,
    },
    metaDivider: {
        width: 3,
        height: 3,
        borderRadius: radius.full,
        backgroundColor: colors.neutral300,
    },
    chipRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: spacingX._5,
        flexWrap: "wrap",
    },
    chip: {
        flexDirection: "row",
        alignItems: "center",
        gap: spacingX._5,
        paddingHorizontal: spacingX._7,
        paddingVertical: verticalScale(4),
        borderRadius: radius.full,
        backgroundColor: colors.primaryLight,
    },
    chipMuted: {
        flexDirection: "row",
        alignItems: "center",
        gap: spacingX._5,
        paddingHorizontal: spacingX._7,
        paddingVertical: verticalScale(4),
        borderRadius: radius.full,
        backgroundColor: colors.neutral100,
    },
    options: {
        gap: spacingY._7,
    },
    option: {
        minHeight: verticalScale(56),
        borderRadius: radius._12,
        borderWidth: 1.5,
        borderColor: colors.neutral200,
        backgroundColor: colors.white,
        overflow: "hidden",
        justifyContent: "center",
    },
    optionVoted: {
        borderColor: colors.primary,
        backgroundColor: colors.primaryLight,
    },
    optionWinner: {
        borderColor: colors.primaryDark,
        backgroundColor: colors.primaryLight,
    },
    progress: {
        position: "absolute",
        left: 0,
        top: 0,
        bottom: 0,
        opacity: 0.18,
    },
    optionContent: {
        minHeight: verticalScale(56),
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        paddingHorizontal: spacingX._10,
        paddingVertical: spacingY._7,
        zIndex: 1,
    },
    optionLeft: {
        flexDirection: "row",
        alignItems: "center",
        gap: spacingX._7,
        flex: 1,
        paddingRight: spacingX._7,
    },
    radio: {
        width: scale(21),
        height: scale(21),
        borderRadius: radius.full,
        borderWidth: 2,
        borderColor: colors.neutral300,
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
        backgroundColor: colors.white,
    },
    radioActive: {
        borderColor: colors.primaryDark,
        backgroundColor: colors.primaryDark,
    },
    optionTextWrap: {
        flex: 1,
        gap: 2,
    },
    optionText: {
        lineHeight: verticalScale(19),
    },
    winnerBadge: {
        width: scale(26),
        height: scale(26),
        borderRadius: radius.full,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: colors.primaryLight,
    },
    bottomRow: {
        flexDirection: "row",
        flexWrap: "wrap",
        alignItems: "center",
        justifyContent: "space-between",
        gap: scale(6),
        paddingTop: spacingY._5,
        borderTopWidth: 1,
        borderTopColor: colors.neutral100,
    },
    bottomInfo: {
        flexDirection: "row",
        alignItems: "center",
        gap: spacingX._5,
        flex: 1,
        minWidth: scale(90),
    },
    bottomDot: {
        width: 3,
        height: 3,
        borderRadius: radius.full,
        backgroundColor: colors.neutral300,
    },
    viewVotesBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        paddingHorizontal: scale(8),
        paddingVertical: verticalScale(3),
        borderRadius: radius.full,
        backgroundColor: colors.primaryLight,
    },
    closeButton: {
        flexDirection: "row",
        alignItems: "center",
        gap: spacingX._5,
        paddingHorizontal: spacingX._7,
        paddingVertical: spacingY._5,
        borderRadius: radius.full,
        backgroundColor: "#fef2f2",
        borderWidth: 1,
        borderColor: "#fecaca",
    },
    closedPill: {
        flexDirection: "row",
        alignItems: "center",
        gap: spacingX._5,
        paddingHorizontal: spacingX._7,
        paddingVertical: spacingY._5,
        borderRadius: radius.full,
        backgroundColor: colors.neutral100,
    },
    time: {
        textAlign: "right",
    },
});

// ─────────────────────────────────────────────
// QUOTED BUBBLE
// ─────────────────────────────────────────────
const QuotedBubble = ({ replyTo, isMe }: { replyTo: ReplyToProps; isMe: boolean }) => (
    <View style={[quotedStyles.container, isMe ? quotedStyles.myQuoted : quotedStyles.theirQuoted]}>
        <View style={[quotedStyles.bar, isMe ? quotedStyles.myBar : quotedStyles.theirBar]} />
        <View style={quotedStyles.textWrap}>
            <Typo size={11} fontWeight="700" color={colors.neutral700}>{replyTo.senderName}</Typo>
            <Typo size={12} color={colors.neutral500} textProps={{ numberOfLines: 1 }}>
                {(replyTo as any).isDeleted ? "This message was deleted" : replyTo.voiceUrl ? "🎤 Voice message" : replyTo.type === "file" ? "📎 File" : formatRichPreviewText(replyTo.content) || "📷 Image"}
            </Typo>
        </View>
    </View>
);

const quotedStyles = StyleSheet.create({
    container: { flexDirection: "row", borderRadius: radius._10, overflow: "hidden", marginBottom: spacingY._5, borderWidth: 1, borderColor: "rgba(0,0,0,0.06)" },
    myQuoted: { backgroundColor: "rgba(0,0,0,0.05)" },
    theirQuoted: { backgroundColor: "rgba(0,0,0,0.04)" },
    bar: { width: 3.5, borderRadius: 2 },
    myBar: { backgroundColor: colors.primaryDark },
    theirBar: { backgroundColor: colors.primary },
    textWrap: { flex: 1, paddingHorizontal: spacingX._10, paddingVertical: spacingY._7, gap: 2 },
});

// ─────────────────────────────────────────────
// REACTION BAR
// ─────────────────────────────────────────────
const ReactionBar = ({ reactions, isMe, currentUserId, onPress }: { reactions: ReactionProps[]; isMe: boolean; currentUserId: string; onPress: (emoji: string) => void }) => {
    const grouped: Record<string, { count: number; users: string[]; hasMe: boolean }> = {};
    reactions.forEach(r => {
        if (!grouped[r.emoji]) grouped[r.emoji] = { count: 0, users: [], hasMe: false };
        grouped[r.emoji].count++;
        grouped[r.emoji].users.push(r.userName);
        if (r.userId === currentUserId) grouped[r.emoji].hasMe = true;
    });
    const entries = Object.entries(grouped);
    if (entries.length === 0) return null;

    return (
        <Animated.View entering={FadeIn.duration(200)} style={[reactionBarStyles.container, isMe ? reactionBarStyles.myAlign : reactionBarStyles.theirAlign]}>
            {entries.map(([emoji, data]) => (
                <TouchableOpacity key={emoji} onPress={() => onPress(emoji)} activeOpacity={0.7} style={[reactionBarStyles.pill, data.hasMe && reactionBarStyles.pillActive]}>
                    <Typo size={13}>{emoji}</Typo>
                    {data.count > 1 && <Typo size={11} fontWeight="700" color={data.hasMe ? colors.primaryDark : colors.neutral600}>{data.count}</Typo>}
                </TouchableOpacity>
            ))}
        </Animated.View>
    );
};

const reactionBarStyles = StyleSheet.create({
    container: { flexDirection: "row", flexWrap: "wrap", gap: 4, marginTop: 4 },
    myAlign: { justifyContent: "flex-end" },
    theirAlign: { justifyContent: "flex-start" },
    pill: {
        flexDirection: "row", alignItems: "center", gap: 4,
        backgroundColor: colors.white, borderRadius: radius.full,
        paddingHorizontal: spacingX._10, paddingVertical: verticalScale(4),
        borderWidth: 1.5, borderColor: colors.neutral200,
        shadowColor: colors.black, shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.06, shadowRadius: 3, elevation: 2,
    },
    pillActive: { backgroundColor: colors.primaryLight, borderColor: colors.primary },
});

// ─────────────────────────────────────────────
// IMAGE VIEWER FOOTER
// ─────────────────────────────────────────────
const ImageViewerFooter = ({ senderName, time }: { senderName: string; time: string }) => (
    <View style={imageViewerStyles.footer}>
        <Typo size={14} fontWeight="600" color={colors.white}>{senderName}</Typo>
        <Typo size={12} color={"rgba(255,255,255,0.6)"}>{time}</Typo>
    </View>
);

const imageViewerStyles = StyleSheet.create({
    footer: { alignItems: "center", paddingBottom: verticalScale(40), gap: 4 },
});

// ─────────────────────────────────────────────
// EDIT MESSAGE MODAL
// ─────────────────────────────────────────────
const EditMessageModal = ({ visible, initialContent, onSave, onClose }: { visible: boolean; initialContent: string; onSave: (newContent: string) => void; onClose: () => void }) => {
    const insets = useSafeAreaInsets();
    const [editText, setEditText] = useState(initialContent);
    const inputRef = useRef<TextInput>(null);

    useEffect(() => {
        if (visible) { setEditText(initialContent); setTimeout(() => inputRef.current?.focus(), 200); }
    }, [visible, initialContent]);

    const handleSave = () => {
        if (!editText.trim()) return;
        if (editText.trim() === initialContent.trim()) { onClose(); return; }
        onSave(editText.trim());
    };

    return (
        <Modal visible={visible} transparent animationType="none" onRequestClose={onClose} statusBarTranslucent>
            <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
            <TouchableWithoutFeedback onPress={onClose}>
                <Animated.View entering={FadeIn.duration(150)} exiting={FadeOut.duration(150)} style={editStyles.overlay}>
                    <TouchableWithoutFeedback>
                        <Animated.View
                            entering={FadeInUp.duration(300).springify()}
                            exiting={FadeOutDown.duration(200)}
                            style={[editStyles.sheet, { paddingBottom: Math.max(insets.bottom, spacingY._20) + spacingY._8 }]}
                        >
                            <View style={editStyles.handle} />
                            <View style={editStyles.header}>
                                <View style={editStyles.headerLeft}>
                                    <View style={editStyles.headerIcon}>
                                        <Icons.PencilSimple size={verticalScale(16)} color={colors.neutral700} weight="bold" />
                                    </View>
                                    <Typo size={17} fontWeight="700" color={colors.neutral900}>Edit Message</Typo>
                                </View>
                                <TouchableOpacity onPress={onClose} activeOpacity={0.7} style={editStyles.closeBtn}>
                                    <Icons.X size={verticalScale(15)} color={colors.neutral600} weight="bold" />
                                </TouchableOpacity>
                            </View>
                            <View style={editStyles.inputWrap}>
                                <TextInput
                                    ref={inputRef}
                                    value={editText}
                                    onChangeText={setEditText}
                                    multiline
                                    style={editStyles.input}
                                    placeholderTextColor={colors.neutral400}
                                    placeholder="Edit your message..."
                                    selectionColor={colors.primary}
                                    maxLength={2000}
                                />
                                <Typo size={11} color={editText.length > 1800 ? colors.rose : colors.neutral400} style={editStyles.charCount}>
                                    {editText.length}/2000
                                </Typo>
                            </View>
                            <View style={editStyles.actions}>
                                <TouchableOpacity onPress={onClose} activeOpacity={0.7} style={editStyles.cancelBtn}>
                                    <Typo size={15} fontWeight="600" color={colors.neutral600}>Cancel</Typo>
                                </TouchableOpacity>
                                <TouchableOpacity
                                    onPress={handleSave}
                                    activeOpacity={0.8}
                                    style={[editStyles.saveBtn, (!editText.trim() || editText.trim() === initialContent.trim()) && editStyles.saveBtnDisabled]}
                                >
                                    <Icons.Check size={verticalScale(16)} color={colors.black} weight="bold" />
                                    <Typo size={15} fontWeight="700" color={colors.black}>Save</Typo>
                                </TouchableOpacity>
                            </View>
                        </Animated.View>
                    </TouchableWithoutFeedback>
                </Animated.View>
            </TouchableWithoutFeedback>
            </KeyboardAvoidingView>
        </Modal>
    );
};

const editStyles = StyleSheet.create({
    overlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "flex-end" },
    sheet: {
        backgroundColor: colors.white, borderTopLeftRadius: radius._30,
        borderTopRightRadius: radius._30, borderCurve: "continuous",
        paddingBottom: verticalScale(34), paddingHorizontal: spacingX._20,
    },
    handle: {
        width: scale(36), height: verticalScale(4), borderRadius: radius.full,
        backgroundColor: colors.neutral300, alignSelf: "center",
        marginTop: verticalScale(10), marginBottom: verticalScale(4),
    },
    header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: spacingY._15 },
    headerLeft: { flexDirection: "row", alignItems: "center", gap: spacingX._10 },
    headerIcon: { width: scale(32), height: scale(32), borderRadius: radius._10, backgroundColor: colors.neutral100, alignItems: "center", justifyContent: "center" },
    closeBtn: { width: scale(30), height: scale(30), borderRadius: radius.full, backgroundColor: colors.neutral100, alignItems: "center", justifyContent: "center" },
    inputWrap: {
        backgroundColor: colors.neutral50, borderRadius: radius._15,
        borderWidth: 1.5, borderColor: colors.primary,
        paddingHorizontal: spacingX._15, paddingTop: spacingY._12,
        paddingBottom: spacingY._7, marginBottom: spacingY._20,
        minHeight: verticalScale(100),
    },
    input: { fontSize: scale(15), color: colors.neutral900, lineHeight: scale(22), padding: 0, margin: 0, textAlignVertical: "top" },
    charCount: { alignSelf: "flex-end", marginTop: spacingY._5 },
    actions: { flexDirection: "row", gap: spacingX._12 },
    cancelBtn: {
        flex: 1, height: verticalScale(50), borderRadius: radius.full,
        backgroundColor: colors.neutral100, alignItems: "center", justifyContent: "center",
        borderWidth: 1, borderColor: colors.neutral200,
    },
    saveBtn: {
        flex: 2, height: verticalScale(50), borderRadius: radius.full,
        backgroundColor: colors.primary, alignItems: "center", justifyContent: "center",
        flexDirection: "row", gap: spacingX._7,
        shadowColor: colors.primary, shadowOffset: { width: 0, height: 3 },
        shadowOpacity: 0.35, shadowRadius: 8, elevation: 4,
    },
    saveBtnDisabled: { opacity: 0.45, shadowOpacity: 0, elevation: 0 },
});

// ─────────────────────────────────────────────
// MESSAGE DELIVERY STATUS
// ─────────────────────────────────────────────
type DeliveryStatus = "sending" | "sent" | "delivered" | "seen";

const DeliveryStatusIcon = React.memo(({
    status,
}: {
    status?: DeliveryStatus;
}) => {
    if (!status) return null;

    return (
        <Animated.View
            key={status}
            entering={FadeIn.duration(140)}
            style={styles.deliveryStatus}
        >
            {status === "sending" ? (
                <Icons.Clock
                    size={verticalScale(12)}
                    color={colors.neutral500}
                    weight="regular"
                />
            ) : status === "sent" ? (
                <Icons.Check
                    size={verticalScale(13)}
                    color={colors.neutral500}
                    weight="bold"
                />
            ) : (
                <Icons.Checks
                    size={verticalScale(14)}
                    color={
                        status === "seen"
                            ? "#0284c7"
                            : colors.neutral500
                    }
                    weight="bold"
                />
            )}
        </Animated.View>
    );
});

// ─────────────────────────────────────────────
// TRANSLATION PRESETS (Feature 2)
// ─────────────────────────────────────────────
const TRANSLATION_LANGUAGES = [
    { code: "en", label: "English 🇬🇧" },
    { code: "es", label: "Spanish 🇪🇸" },
    { code: "fr", label: "French 🇫🇷" },
    { code: "de", label: "German 🇩🇪" },
    { code: "hi", label: "Hindi 🇮🇳" },
    { code: "ja", label: "Japanese 🇯🇵" },
];

// ─────────────────────────────────────────────
// MAIN MESSAGE ITEM
// ─────────────────────────────────────────────
const MessageItem = ({
    item,
    isDirect,
    onReply,
    onReact,
    onForward,
    onToggleStar,
    onPin,
    onUnpin,
    deliveryStatus,
    searchHighlight,
    isTargetHighlight,
    customBubbleMine,
    customBubbleOther,
    isNotesToSelf = false,
    onLocalDelete,
    onLocalEdit,
    isSelectionMode = false,
    isSelected = false,
    onToggleSelect,
    onEnterSelectionMode,
    onToggleChecklistLocal,
    onReplayGame,
    onReportMessage,
    bubbleCornerStyle = "rounded",
    chatFontScale = "standard",
}: {
    item: MessageProps;
    isDirect: boolean;
    onReply: (item: MessageProps) => void;
    onReact: (messageId: string, emoji: string) => void;
    onForward?: (item: MessageProps) => void;
    onToggleStar?: (messageId: string) => void;
    onPin?: (messageId: string) => void;
    onUnpin?: (messageId: string) => void;
    deliveryStatus?: DeliveryStatus;
    searchHighlight?: string;
    isTargetHighlight?: boolean;
    customBubbleMine?: string;
    customBubbleOther?: string;
    isNotesToSelf?: boolean;
    onLocalDelete?: (messageId: string) => void;
    onLocalEdit?: (messageId: string, newContent: string) => void;
    isSelectionMode?: boolean;
    isSelected?: boolean;
    onToggleSelect?: (messageId: string) => void;
    onEnterSelectionMode?: (messageId: string) => void;
    onToggleChecklistLocal?: (messageId: string, itemId: string) => void;
    onReplayGame?: (kind: "dice" | "coin" | "8ball" | "rps") => void;
    onReportMessage?: (item: MessageProps) => void;
    bubbleCornerStyle?: BubbleCornerStyle;
    chatFontScale?: ChatFontScale;
}) => {
    const { user: currentUser } = useAuth();
    const insets = useSafeAreaInsets();
    const { width: screenWidth } = useWindowDimensions();
    const isMe = Boolean(currentUser?.id && item?.sender?.id && String(currentUser.id) === String(item.sender.id));
    const formattedTime = useMemo(() => formatTime12h(item.createdAt), [item.createdAt]);

    const [showActions, setShowActions] = useState(false);
    const [showEmojiGrid, setShowEmojiGrid] = useState(false);
    const [showToast, setShowToast] = useState(false);
    const [showImageViewer, setShowImageViewer] = useState(false);
    const [isViewOnceSessionOpen, setIsViewOnceSessionOpen] = useState(false);
    const [showEditModal, setShowEditModal] = useState(false);
    const [translatedText, setTranslatedText] = useState<string | null>(null);
    const [selectedTargetLang, setSelectedTargetLang] = useState<{ code: string; label: string }>({ code: "es", label: "Spanish 🇪🇸" });
    const [isTranslating, setIsTranslating] = useState(false);
    const [showOriginal, setShowOriginal] = useState(false);
    const [checklistOverrides, setChecklistOverrides] = useState<Record<string, boolean>>({});
    const [splitOverrides, setSplitOverrides] = useState<Record<string, boolean>>({});
    const [eventRsvp, setEventRsvp] = useState<EventRsvpChoice | null>(null);
    const [wyrPick, setWyrPick] = useState<"A" | "B" | null>(null);
    const [favoriteReactions, setFavoriteReactions] = useState<string[]>(DEFAULT_FAVORITE_REACTIONS);
    const [isLocalSilent, setIsLocalSilent] = useState(false);
    const pendingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    useEffect(() => {
        getFavoriteReactions().then(setFavoriteReactions);
        return subscribeFeatureUpdates(() => {
            getFavoriteReactions().then(setFavoriteReactions);
        });
    }, []);

    useEffect(() => {
        if (!isViewOnceSessionOpen) return;
        const sub = AppState.addEventListener("change", (nextState) => {
            if (nextState !== "active") {
                setShowImageViewer(false);
                setIsViewOnceSessionOpen(false);
            }
        });
        return () => sub.remove();
    }, [isViewOnceSessionOpen]);

    useEffect(() => {
        return () => {
            if (pendingTimerRef.current) {
                clearTimeout(pendingTimerRef.current);
                pendingTimerRef.current = null;
            }
        };
    }, []);

    const parsedRichCard = useMemo(() => parseBubblyCard(item.content), [item.content]);
    const isChecklistMessage = item.type === "checklist" || parsedRichCard?.kind === "checklist";
    const resolvedChecklist = useMemo(() => {
        const base = item.checklist || (parsedRichCard?.kind === "checklist" ? parsedRichCard.data : null);
        if (!base) return null;
        const remoteMap = item.cardState?.checklistCompleted || {};
        return {
            ...base,
            items: (base.items || []).map((it, idx) => {
                const idxKey = String(idx);
                const merged =
                    checklistOverrides[it.id] !== undefined
                        ? checklistOverrides[it.id]
                        : remoteMap[idxKey] !== undefined
                        ? Boolean(remoteMap[idxKey])
                        : it.completed;
                return {
                    ...it,
                    completed: merged,
                };
            }),
        };
    }, [item.checklist, item.cardState?.checklistCompleted, parsedRichCard, checklistOverrides]);

    useEffect(() => {
        setChecklistOverrides({});
    }, [item.checklist, item.cardState?.checklistCompleted]);

    useEffect(() => {
        if (!isChecklistMessage) return;
        if (!isNotesToSelf && item.type === "checklist" && item.checklist) return;
        getLocalChecklistOverrides(item.id).then((ov) => {
            if (Object.keys(ov).length > 0) setChecklistOverrides(ov);
        });
    }, [item.id, isChecklistMessage, isNotesToSelf, item.type, item.checklist]);

    useEffect(() => {
        if (parsedRichCard?.kind !== "split") return;
        getLocalSplitOverrides(item.id).then((ov) => {
            if (Object.keys(ov).length > 0) setSplitOverrides(ov);
        });
    }, [item.id, parsedRichCard?.kind]);

    useEffect(() => {
        if (parsedRichCard?.kind === "event") {
            getLocalEventRsvp(item.id).then(setEventRsvp);
        } else if (parsedRichCard?.kind === "wyr") {
            getLocalWyrPick(item.id).then(setWyrPick);
        }
    }, [item.id, parsedRichCard?.kind]);

    const handleSplitToggle = (participantId: string) => {
        if (parsedRichCard?.kind !== "split") return;
        const targetIdx = parsedRichCard.data.participants.findIndex((p) => p.id === participantId);
        const target = targetIdx >= 0 ? parsedRichCard.data.participants[targetIdx] : undefined;
        const remoteMap = item.cardState?.splitPaid || {};
        const keyForSync = participantId.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 32) || String(Math.max(0, targetIdx));
        const currentVal =
            splitOverrides[participantId] !== undefined
                ? splitOverrides[participantId]
                : remoteMap[keyForSync] !== undefined
                ? Boolean(remoteMap[keyForSync])
                : !!target?.paid;
        const nextVal = !currentVal;
        setSplitOverrides((prev) => ({ ...prev, [participantId]: nextVal }));
        if (isNotesToSelf) {
            toggleLocalSplitPaid(item.id, participantId, nextVal);
        } else if (item.conversationId) {
            interactRichCard({
                messageId: item.id,
                conversationId: item.conversationId,
                cardKind: "split",
                actionKey: keyForSync,
                value: nextVal,
            });
        }
    };

    useEffect(() => {
        if (item.isSilent) return;
        getLocalSilentIds().then((ids) => {
            if (ids.has(item.id)) setIsLocalSilent(true);
        });
    }, [item.id, item.isSilent]);

    const handleChecklistToggle = (itemId: string) => {
        const base = item.checklist || (parsedRichCard?.kind === "checklist" ? parsedRichCard.data : null);
        const targetIdx = base?.items?.findIndex((it) => it.id === itemId) ?? -1;
        const target = targetIdx >= 0 ? base?.items?.[targetIdx] : undefined;
        const remoteMap = item.cardState?.checklistCompleted || {};
        const idxKey = String(Math.max(0, targetIdx));
        const currentVal =
            checklistOverrides[itemId] !== undefined
                ? checklistOverrides[itemId]
                : remoteMap[idxKey] !== undefined
                ? Boolean(remoteMap[idxKey])
                : !!target?.completed;
        const nextVal = !currentVal;
        setChecklistOverrides((prev) => ({ ...prev, [itemId]: nextVal }));
        if (isNotesToSelf) {
            toggleLocalChecklistOverride(item.id, itemId, nextVal);
            onToggleChecklistLocal?.(item.id, itemId);
        } else if (item.conversationId && (item.type === "checklist" || parsedRichCard?.kind === "checklist")) {
            if (item.isEncrypted && targetIdx >= 0) {
                interactRichCard({
                    messageId: item.id,
                    conversationId: item.conversationId,
                    cardKind: "checklist",
                    actionKey: idxKey,
                    value: nextVal,
                });
            } else if (item.type === "checklist" && item.checklist) {
                toggleChecklistItem({ messageId: item.id, conversationId: item.conversationId, itemId });
            } else if (targetIdx >= 0) {
                interactRichCard({
                    messageId: item.id,
                    conversationId: item.conversationId,
                    cardKind: "checklist",
                    actionKey: idxKey,
                    value: nextVal,
                });
            }
        } else {
            toggleLocalChecklistOverride(item.id, itemId, nextVal);
        }
    };

    const computedFontSize = chatFontScale === "compact" ? 13.5 : chatFontScale === "large" ? 17 : 15;
    const cornerOverrideStyle =
        bubbleCornerStyle === "sharp"
            ? { borderRadius: radius._8 }
            : bubbleCornerStyle === "minimal"
            ? { borderRadius: radius._12, borderWidth: 0, shadowOpacity: 0, elevation: 0 }
            : undefined;

    useEffect(() => {
        return () => {
            if (pendingTimerRef.current) clearTimeout(pendingTimerRef.current);
        };
    }, []);

    const reactions = item.reactions || [];
    const currentUserReaction = reactions.find(r => r.userId === currentUser?.id)?.emoji;
    const isVoiceMessage = !!item.voiceUrl;
    const isDeleted = !!item.isDeleted;
    const isFileMessage = !!item.attachmentMeta && item.type === "file";
    const isVideoMessage = item.type === "video" && !!(item.attachmentMeta?.url || item.attachement);
    const isLocationMessage = item.type === "location" && !!item.location;
    const isViewOnce = !!item.isViewOnce;
    const isViewOnceOpened = isViewOnce && (
        (item.viewOnceOpenedBy || []).includes(currentUser?.id || "") ||
        (!isMe && (item.viewOnceOpenedBy || []).length > 0)
    );
    const isImageMessage = !!item.attachement && !isFileMessage && !isVideoMessage && !isViewOnce;
    const isStickerMessage = isImageMessage && Boolean(item.attachmentMeta?.isSticker);
    const isGifMessage = isImageMessage && !isStickerMessage && (
        item.attachmentMeta?.mimeType === "image/gif" ||
        Boolean(item.attachement && item.attachement.split("?")[0].toLowerCase().endsWith(".gif"))
    );
    const isPollMessage =
        item.type === "poll" ||
        (
            !!item.poll &&
            typeof item.poll.question === "string" &&
            item.poll.question.trim().length > 0 &&
            Array.isArray(item.poll.options) &&
            item.poll.options.length >= 2
        );
    const isCallMessage =
        item.type === "call" &&
        !!item.callMeta &&
        (item.callMeta.kind === "voice" || item.callMeta.kind === "video");

    const detectedUrl = useMemo(() => {
        if (!item.content || isVoiceMessage || isFileMessage || isCallMessage) return null;
        const match = item.content.match(/(https?:\/\/[^\s]+|www\.[^\s]+)/i);
        return match ? match[0] : null;
    }, [item.content, isVoiceMessage, isFileMessage, isCallMessage]);

    const detectedCodeSnippet = useMemo(() => {
        if (!item.content || isVoiceMessage || isFileMessage || isCallMessage || parsedRichCard) return null;
        const fenced = item.content.match(/```(?:[a-zA-Z0-9_-]+)?\n?([\s\S]*?)```/);
        if (fenced && fenced[1]?.trim()) return fenced[1].trim();
        const inline = item.content.match(/`([^`\n]+)`/);
        return inline && inline[1]?.trim() ? inline[1].trim() : null;
    }, [item.content, isVoiceMessage, isFileMessage, isCallMessage, parsedRichCard]);

    // ── Swipe-to-reply & Double-tap quick heart react ──
    const swipeX = useRef(new RNAnimated.Value(0)).current;
    const swipeTriggeredRef = useRef(false);
    const lastTapRef = useRef<number>(0);
    const heartScale = useRef(new RNAnimated.Value(0)).current;
    const heartOpacity = useRef(new RNAnimated.Value(0)).current;
    const heartTranslateY = useRef(new RNAnimated.Value(0)).current;
    const [showHeartBurst, setShowHeartBurst] = useState(false);

    const triggerHeartBurst = () => {
        hapticTap("heartbeat");
        setShowHeartBurst(true);
        heartScale.setValue(0.2);
        heartOpacity.setValue(1);
        heartTranslateY.setValue(0);

        RNAnimated.parallel([
            RNAnimated.sequence([
                RNAnimated.spring(heartScale, { toValue: 1.4, friction: 4, useNativeDriver: true }),
                RNAnimated.timing(heartScale, { toValue: 1.0, duration: 200, useNativeDriver: true }),
            ]),
            RNAnimated.timing(heartTranslateY, { toValue: -35, duration: 650, useNativeDriver: true }),
            RNAnimated.sequence([
                RNAnimated.delay(400),
                RNAnimated.timing(heartOpacity, { toValue: 0, duration: 250, useNativeDriver: true }),
            ]),
        ]).start(() => {
            setShowHeartBurst(false);
        });
    };

    const handleBubblePress = () => {
        if (isSelectionMode) {
            onToggleSelect?.(item.id);
            return;
        }
        const now = Date.now();
        if (now - lastTapRef.current < 320) {
            triggerHeartBurst();
            onReact(item.id, "❤️");
            lastTapRef.current = 0;
        } else {
            lastTapRef.current = now;
            if (isViewOnce) {
                handleViewOncePress();
            } else if (isImageMessage) {
                handleImagePress();
            }
        }
    };

    const panResponder = useMemo(() =>
        PanResponder.create({
            onStartShouldSetPanResponder: () => false,
            onMoveShouldSetPanResponder: (_, gestureState) => {
                return !isDeleted && !isSelectionMode && gestureState.dx > 12 && Math.abs(gestureState.dx) > Math.abs(gestureState.dy) * 1.5;
            },
            onPanResponderMove: (_, gestureState) => {
                if (gestureState.dx > 0) {
                    const clamped = Math.min(gestureState.dx * 0.55, 70);
                    swipeX.setValue(clamped);
                    if (gestureState.dx > 45 && !swipeTriggeredRef.current) {
                        swipeTriggeredRef.current = true;
                        hapticTap("rigid");
                    } else if (gestureState.dx <= 45 && swipeTriggeredRef.current) {
                        swipeTriggeredRef.current = false;
                    }
                }
            },
            onPanResponderRelease: (_, gestureState) => {
                swipeTriggeredRef.current = false;
                if (gestureState.dx > 45) {
                    onReply(item);
                }
                RNAnimated.spring(swipeX, {
                    toValue: 0,
                    friction: 6,
                    tension: 60,
                    useNativeDriver: true,
                }).start();
            },
            onPanResponderTerminate: () => {
                swipeTriggeredRef.current = false;
                RNAnimated.spring(swipeX, {
                    toValue: 0,
                    useNativeDriver: true,
                }).start();
            },
        }),
    [isDeleted, isSelectionMode, item, onReply]);

    const handleLongPress = () => {
        if (isSelectionMode) {
            hapticTap("medium");
            onToggleSelect?.(item.id);
            return;
        }
        if (isDeleted || isPollMessage) return;
        hapticTap("rigid");
        setShowActions(true);
    };
    const handleDismiss = () => setShowActions(false);

    const handleCopy = async () => {
        hapticTap("medium");
        if (item.content) {
            try { await Clipboard.setStringAsync(formatRichPreviewText(item.content)); } catch {}
        }
        setShowActions(false);
        setShowToast(true);
        if (pendingTimerRef.current) clearTimeout(pendingTimerRef.current);
        pendingTimerRef.current = setTimeout(() => setShowToast(false), 1800);
    };

    const handleTranslate = () => {
        if (!item.content) return;
        setShowActions(false);
        if (pendingTimerRef.current) clearTimeout(pendingTimerRef.current);
        pendingTimerRef.current = setTimeout(() => {
            BubblyAlert.alert(
                "Translate Message",
                "Choose target language:",
                [
                    ...TRANSLATION_LANGUAGES.map(lang => ({
                        text: lang.label,
                        onPress: async () => {
                            setSelectedTargetLang(lang);
                            setIsTranslating(true);
                            const res = await translateMessage(item.content, lang.code);
                            if (res.success && res.data?.translatedText) {
                                setTranslatedText(res.data.translatedText);
                                setShowOriginal(false);
                            } else {
                                BubblyAlert.alert("Translation", res.msg || "Could not translate message");
                            }
                            setIsTranslating(false);
                        }
                    })),
                    { text: "Cancel", style: "cancel" }
                ]
            );
        }, 90);
    };

    const handleReply = () => { hapticTap("heavy"); setShowActions(false); onReply(item); };
    const handleForward = () => { hapticTap("heavy"); setShowActions(false); onForward?.(item); };
    const handleToggleStar = () => {
        hapticTap("rigid");
        setShowActions(false);
        if (onToggleStar) {
            onToggleStar(item.id);
        } else {
            toggleStarMessage({ messageId: item.id, conversationId: item.conversationId });
        }
    };
    const handlePinToggle = () => {
        hapticTap("rigid");
        setShowActions(false);
        if (item.isPinned) {
            if (onUnpin) onUnpin(item.id);
            else unpinMessage({ conversationId: item.conversationId, messageId: item.id });
        } else {
            if (onPin) onPin(item.id);
            else pinMessage({ conversationId: item.conversationId, messageId: item.id });
        }
    };
    const handleViewOncePress = () => {
        if (isViewOnceOpened && !isViewOnceSessionOpen) return;
        hapticTap("boom");
        setIsViewOnceSessionOpen(true);
        setShowImageViewer(true);
        if (!isMe && item.conversationId) {
            openViewOnce({ messageId: item.id, conversationId: item.conversationId });
        }
    };
    const handleOpenEmojiGrid = () => {
        hapticTap("medium");
        setShowActions(false);
        if (pendingTimerRef.current) clearTimeout(pendingTimerRef.current);
        pendingTimerRef.current = setTimeout(() => setShowEmojiGrid(true), 150);
    };
    const handleEmojiSelect = (emoji: string) => { hapticTap(emoji === "❤️" ? "heartbeat" : "heavy"); setShowEmojiGrid(false); onReact(item.id, emoji); };
    const handleQuickEmoji = (emoji: string) => { hapticTap(emoji === "❤️" ? "heartbeat" : "heavy"); setShowActions(false); onReact(item.id, emoji); };
    const handleReactionPill = (emoji: string) => { if (isDeleted) return; hapticTap(emoji === "❤️" ? "heartbeat" : "heavy"); onReact(item.id, emoji); };
    const handleImagePress = () => { hapticTap("medium"); setShowImageViewer(true); };

    const handleDelete = () => {
        setShowActions(false);
        if (pendingTimerRef.current) clearTimeout(pendingTimerRef.current);
        pendingTimerRef.current = setTimeout(() => {
            BubblyAlert.alert(
                "Delete Message",
                isNotesToSelf
                    ? "Delete this note from your device?"
                    : "This message will be deleted for everyone. This cannot be undone.",
                [
                    { text: "Cancel", style: "cancel" },
                    {
                        text: "Delete",
                        style: "destructive",
                        onPress: () => {
                            if (isNotesToSelf && onLocalDelete) {
                                onLocalDelete(item.id);
                            } else {
                                deleteMessage({ messageId: item.id, conversationId: item.conversationId });
                            }
                        },
                    },
                ]
            );
        }, 90);
    };

    const handleEdit = () => {
        setShowActions(false);
        if (pendingTimerRef.current) clearTimeout(pendingTimerRef.current);
        pendingTimerRef.current = setTimeout(() => setShowEditModal(true), 150);
    };
    const handleEditSave = async (newContent: string) => {
        setShowEditModal(false);
        if (isNotesToSelf && onLocalEdit) {
            onLocalEdit(item.id, newContent);
            return;
        }
        if (!currentUser?.id || !item.conversationId) return;
        const convKey = await getOrCreateConversationKey(
            item.conversationId,
            currentUser.id,
            []
        ).catch(() => null);
        if (!convKey) {
            BubblyAlert.alert("Encryption Key Pending", "Cannot encrypt edited message right now. Please try again.");
            return;
        }
        const e2ee = encryptMessagePayload({ content: newContent, type: item.type || "text" }, convKey);
        editMessage({
            messageId: item.id,
            conversationId: item.conversationId,
            content: "",
            isEncrypted: true,
            e2ee,
        });
    };
    const handleOpenFile = async () => {
        if (!item.attachmentMeta?.url) return;
        if (!isSafeExternalUrl(item.attachmentMeta.url)) {
            BubblyAlert.alert("Unsafe Link", "This file link cannot be opened.");
            return;
        }
        try {
            const supported = await Linking.canOpenURL(item.attachmentMeta.url);
            if (supported) await Linking.openURL(item.attachmentMeta.url);
            else BubblyAlert.alert("Cannot open", "No app found to open this file type.");
        } catch { BubblyAlert.alert("Error", "Could not open the file."); }
    };

    // ── DELETED MESSAGE ──
    if (isDeleted) {
        return (
            <View style={[styles.messageContainer, isMe ? styles.myMessage : styles.theirMessage]}>
                {!isMe && !isDirect && <Avatar size={28} uri={item?.sender?.avatar} style={styles.messageAvatar} />}
                <View style={[styles.messageBubble, styles.deletedBubble, isMe ? styles.myBubbleRadius : styles.theirBubbleRadius]}>
                    <View style={styles.deletedContent}>
                        <Icons.ProhibitInset size={verticalScale(13)} color={colors.neutral400} weight="regular" />
                        <Typo size={13} color={colors.neutral400} style={styles.deletedText}>
                            {isMe ? "You deleted this message" : "This message was deleted"}
                        </Typo>
                    </View>
                    <Typo size={10} fontWeight="500" color={colors.neutral300} style={styles.timeStamp}>{formattedTime}</Typo>
                </View>
            </View>
        );
    }

    // ── MESSAGE RENDER ──
    return (
        <>
            <View style={styles.swipeContainer} {...panResponder.panHandlers}>
                {/* ── Swipe-to-reply background icon ── */}
                <RNAnimated.View
                    pointerEvents="none"
                    style={[
                        styles.swipeReplyIconWrap,
                        {
                            opacity: swipeX.interpolate({
                                inputRange: [0, 15, 45],
                                outputRange: [0, 0.6, 1],
                                extrapolate: 'clamp',
                            }),
                            transform: [
                                {
                                    scale: swipeX.interpolate({
                                        inputRange: [0, 45],
                                        outputRange: [0.5, 1],
                                        extrapolate: 'clamp',
                                    }),
                                },
                                {
                                    translateX: swipeX.interpolate({
                                        inputRange: [0, 60],
                                        outputRange: [-15, 8],
                                        extrapolate: 'clamp',
                                    }),
                                },
                            ],
                        },
                    ]}
                >
                    <View style={styles.swipeReplyIconCircle}>
                        <Icons.ArrowBendUpLeft size={verticalScale(16)} color={colors.white} weight="bold" />
                    </View>
                </RNAnimated.View>

                <RNAnimated.View
                    style={[
                        styles.messageContainer,
                        isMe ? styles.myMessage : styles.theirMessage,
                        isTargetHighlight && styles.targetHighlight,
                        isSelected && { backgroundColor: "rgba(245, 158, 11, 0.14)", borderRadius: radius._15, padding: 3 },
                        { transform: [{ translateX: swipeX }] },
                    ]}
                >
                    {isSelectionMode && (
                        <TouchableOpacity
                            onPress={() => onToggleSelect?.(item.id)}
                            activeOpacity={0.7}
                            style={{ alignSelf: "center", paddingRight: scale(4) }}
                        >
                            <View style={{
                                width: scale(22),
                                height: scale(22),
                                borderRadius: radius.full,
                                borderWidth: 2,
                                borderColor: isSelected ? colors.primaryDark : colors.neutral400,
                                backgroundColor: isSelected ? colors.primary : colors.white,
                                alignItems: "center",
                                justifyContent: "center",
                            }}>
                                {isSelected && <Icons.Check size={12} color={colors.black} weight="bold" />}
                            </View>
                        </TouchableOpacity>
                    )}
                    {!isMe && !isDirect && (
                        <Avatar
                            size={28}
                            uri={item?.sender?.avatar}
                            style={styles.messageAvatar}
                        />
                    )}

                    <View style={styles.bubbleColumn}>
                        {/* Double-tap Heart Burst Overlay */}
                        {showHeartBurst && (
                            <RNAnimated.View
                                pointerEvents="none"
                                style={[
                                    styles.heartBurstWrap,
                                    {
                                        opacity: heartOpacity,
                                        transform: [
                                            { scale: heartScale },
                                            { translateY: heartTranslateY },
                                        ],
                                    },
                                ]}
                            >
                                <Typo size={46}>❤️</Typo>
                            </RNAnimated.View>
                        )}

                        {isPollMessage ? (
                            <PollBubble
                                messageId={item.id}
                                conversationId={item.conversationId || ''}
                                poll={item.poll!}
                                isMe={isMe}
                                currentUserId={currentUser?.id || ''}
                                senderName={item.sender?.name}
                                formattedTime={formattedTime}
                            />
                        ) : isCallMessage ? (
                            <CallMessageBubble
                                kind={item.callMeta!.kind}
                                status={item.callMeta!.status}
                                duration={item.callMeta!.duration || 0}
                                isMe={isMe}
                                formattedTime={formattedTime}
                            />
                        ) : isStickerMessage ? (
                            <Pressable
                                onPress={handleBubblePress}
                                onLongPress={handleLongPress}
                                delayLongPress={220}
                                style={[
                                    styles.stickerBubbleWrap,
                                    isMe ? { alignItems: "flex-end" } : { alignItems: "flex-start" },
                                ]}
                            >
                                {item.isForwarded && (
                                    <View style={styles.stickerMetaPill}>
                                        <Icons.ArrowBendUpRight size={verticalScale(10)} color={colors.neutral600} weight="bold" />
                                        <Typo size={10} color={colors.neutral600} style={{ fontStyle: "italic" }}>
                                            Forwarded
                                        </Typo>
                                    </View>
                                )}
                                {!isMe && !isDirect && (
                                    <View style={styles.stickerMetaPill}>
                                        <Typo color={colors.neutral800} fontWeight="700" size={11}>
                                            {item?.sender?.name || "Unknown"}
                                        </Typo>
                                    </View>
                                )}
                                {item.replyTo && (
                                    <QuotedBubble
                                        replyTo={item.replyTo}
                                        isMe={isMe}
                                    />
                                )}
                                <StickerMaskedView
                                    uri={item.attachement!}
                                    shape={item.attachmentMeta?.stickerShape || "squircle"}
                                    size={scale(152)}
                                    caption={item.attachmentMeta?.stickerCaption}
                                    captionColor={item.attachmentMeta?.stickerCaptionColor}
                                    captionOutline={item.attachmentMeta?.stickerCaptionOutline}
                                />
                                <View style={styles.stickerTimePill}>
                                    {item.isSaved && (
                                        <Icons.Star size={verticalScale(10)} color="#eab308" weight="fill" />
                                    )}
                                    {item.isPinned && (
                                        <Icons.PushPin size={verticalScale(10)} color={colors.primaryDark} weight="fill" />
                                    )}
                                    <Typo size={10} fontWeight="600" color={colors.neutral700}>
                                        {formattedTime}
                                    </Typo>
                                    {isMe && <DeliveryStatusIcon status={deliveryStatus} />}
                                </View>
                            </Pressable>
                        ) : (
                            <Pressable
                                onPress={handleBubblePress}
                                onLongPress={handleLongPress}
                                delayLongPress={220}
                                style={({ pressed }) => [
                                    styles.messageBubble,
                                    isMe
                                        ? (customBubbleMine ? { backgroundColor: customBubbleMine } : styles.myBubble)
                                        : (customBubbleOther ? { backgroundColor: customBubbleOther } : styles.theirBubble),
                                    isMe ? styles.myBubbleRadius : styles.theirBubbleRadius,
                                    cornerOverrideStyle,
                                    pressed && styles.bubblePressed,
                                ]}
                            >
                            {/* ── Forwarded badge ── */}
                            {item.isForwarded && (
                                <View style={styles.forwardedRow}>
                                    <Icons.ArrowBendUpRight size={verticalScale(11)} color={colors.neutral500} weight="bold" />
                                    <Typo size={11} color={colors.neutral500} style={{ fontStyle: "italic" }}>
                                        Forwarded
                                    </Typo>
                                </View>
                            )}

                            {/* ── Sender name group only ── */}
                            {!isMe && !isDirect && (
                                <Typo
                                    color={colors.neutral700}
                                    fontWeight="600"
                                    size={12}
                                    style={styles.senderName}
                                >
                                    {item?.sender?.name || "Unknown"}
                                </Typo>
                            )}

                            {/* ── Quoted reply ── */}
                            {item.replyTo && (
                                <QuotedBubble
                                    replyTo={item.replyTo}
                                    isMe={isMe}
                                />
                            )}

                            {/* ── Voice message ── */}
                            {isVoiceMessage && (
                                <VoiceMessageBubble
                                    messageId={item.id}
                                    voiceUrl={item.voiceUrl!}
                                    voiceDuration={item.voiceDuration || 0}
                                    isMe={isMe}
                                    isEncrypted={Boolean(item.isEncrypted)}
                                    initialTranscript={item.transcript}
                                />
                            )}

                            {/* ── View Once Photo ── */}
                            {isViewOnce && (
                                <ViewOnceBubble
                                    isOpened={!!isViewOnceOpened}
                                    isMe={isMe}
                                    onPress={handleViewOncePress}
                                />
                            )}

                            {/* ── Image / Animated GIF ── */}
                            {isImageMessage && (
                                <TouchableOpacity
                                    onPress={handleImagePress}
                                    onLongPress={handleLongPress}
                                    delayLongPress={200}
                                    activeOpacity={0.9}
                                >
                                    <Image
                                        source={item.attachement!}
                                        contentFit="cover"
                                        style={styles.attachement}
                                        transition={80}
                                        cachePolicy="memory-disk"
                                        autoplay={true}
                                    />
                                    {(isGifMessage || item.attachmentMeta?.isHd) && (
                                        <View style={[styles.hdBadge, isGifMessage && { backgroundColor: '#7c3aed' }]}>
                                            <Typo size={9} fontWeight="800" color={colors.white}>
                                                {isGifMessage ? "GIF" : "HD"}
                                            </Typo>
                                        </View>
                                    )}
                                    <View style={styles.zoomHint}>
                                        <Icons.MagnifyingGlassPlus
                                            size={verticalScale(13)}
                                            color={colors.white}
                                            weight="bold"
                                        />
                                    </View>
                                </TouchableOpacity>
                            )}

                            {/* ── Video bubble ── */}
                            {isVideoMessage && (
                                <TouchableOpacity
                                    onPress={() => {
                                        const url = item.attachmentMeta?.url || item.attachement;
                                        if (url && isSafeExternalUrl(url)) Linking.openURL(url).catch(() => BubblyAlert.alert("Error", "Could not open video"));
                                    }}
                                    activeOpacity={0.85}
                                    style={{
                                        flexDirection: "row",
                                        alignItems: "center",
                                        gap: spacingX._10,
                                        backgroundColor: isMe ? "rgba(0,0,0,0.08)" : colors.neutral100,
                                        borderRadius: radius._12,
                                        padding: spacingX._12,
                                    }}
                                >
                                    <Icons.PlayCircle size={verticalScale(28)} color={colors.primaryDark} weight="fill" />
                                    <View style={{ flex: 1 }}>
                                        <Typo size={13.5} fontWeight="700" color={colors.neutral900} textProps={{ numberOfLines: 1 }}>
                                            {item.attachmentMeta?.name || "Video Clip"}
                                        </Typo>
                                        <Typo size={11} color={colors.neutral500}>
                                            {item.attachmentMeta?.size ? formatFileSize(item.attachmentMeta.size) : "Tap to watch"}
                                        </Typo>
                                    </View>
                                </TouchableOpacity>
                            )}

                            {/* ── Location bubble ── */}
                            {isLocationMessage && item.location && (
                                <TouchableOpacity
                                    onPress={() => {
                                        const { latitude, longitude } = item.location!;
                                        Linking.openURL(`https://maps.google.com/?q=${latitude},${longitude}`).catch(() => {});
                                    }}
                                    activeOpacity={0.85}
                                    style={{
                                        flexDirection: "row",
                                        alignItems: "center",
                                        gap: spacingX._10,
                                        backgroundColor: isMe ? "rgba(0,0,0,0.08)" : colors.neutral100,
                                        borderRadius: radius._12,
                                        padding: spacingX._12,
                                    }}
                                >
                                    <Icons.MapPin size={verticalScale(24)} color={colors.rose} weight="fill" />
                                    <View style={{ flex: 1 }}>
                                        <Typo size={13.5} fontWeight="700" color={colors.neutral900} textProps={{ numberOfLines: 1 }}>
                                            {item.location.label || "Shared Location"}
                                        </Typo>
                                        <Typo size={11} color={colors.neutral500}>
                                            {item.location.latitude.toFixed(4)}, {item.location.longitude.toFixed(4)} • Open Maps
                                        </Typo>
                                    </View>
                                </TouchableOpacity>
                            )}

                            {/* ── File bubble ── */}
                            {isFileMessage && item.attachmentMeta && (
                                <FileBubble
                                    meta={item.attachmentMeta}
                                    isMe={isMe}
                                />
                            )}

                            {/* ── Rich Card or Markdown Text Content ── */}
                            {resolvedChecklist ? (
                                <ChecklistCardBubble
                                    checklist={resolvedChecklist}
                                    isMe={isMe}
                                    onToggleItem={handleChecklistToggle}
                                />
                            ) : parsedRichCard?.kind === "game" ? (
                                <GameCardBubble
                                    game={parsedRichCard.data}
                                    onPlayAgain={onReplayGame}
                                />
                            ) : parsedRichCard?.kind === "countdown" ? (
                                <CountdownCardBubble countdown={parsedRichCard.data} />
                            ) : parsedRichCard?.kind === "split" ? (
                                <SplitBillCardBubble
                                    split={parsedRichCard.data}
                                    overrides={{
                                        ...Object.fromEntries(
                                            (parsedRichCard.data.participants || []).map((p) => {
                                                const key = p.id.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 32);
                                                const remoteVal = item.cardState?.splitPaid?.[key];
                                                return [p.id, remoteVal !== undefined ? Boolean(remoteVal) : !!p.paid];
                                            })
                                        ),
                                        ...splitOverrides,
                                    }}
                                    onTogglePaid={handleSplitToggle}
                                />
                            ) : parsedRichCard?.kind === "doodle" ? (
                                <DoodleCardBubble doodle={parsedRichCard.data} />
                            ) : parsedRichCard?.kind === "event" ? (
                                (() => {
                                    const remoteRsvps = item.cardState?.eventRsvp || {};
                                    const myRemoteRsvp = currentUser?.id ? remoteRsvps[currentUser.id] : undefined;
                                    const allRsvps = Object.values(remoteRsvps);
                                    const rsvpCounts = {
                                        going: allRsvps.filter((v) => v === "going").length,
                                        maybe: allRsvps.filter((v) => v === "maybe").length,
                                        declined: allRsvps.filter((v) => v === "declined").length,
                                    };
                                    return (
                                        <EventCardBubble
                                            event={parsedRichCard.data}
                                            rsvp={eventRsvp || myRemoteRsvp}
                                            counts={rsvpCounts}
                                            onSelectRsvp={(choice) => {
                                                setEventRsvp(choice);
                                                if (isNotesToSelf || !item.conversationId) {
                                                    setLocalEventRsvp(item.id, choice);
                                                } else {
                                                    interactRichCard({
                                                        messageId: item.id,
                                                        conversationId: item.conversationId,
                                                        cardKind: "event",
                                                        value: choice,
                                                    });
                                                }
                                            }}
                                            onRemindMe={async () => {
                                                const targetMs = new Date(parsedRichCard.data.whenIso).getTime();
                                                const delayMs = Math.max(60000, targetMs - Date.now() - 15 * 60 * 1000);
                                                const r = await scheduleMessageReminder({
                                                    messageId: item.id,
                                                    conversationId: item.conversationId,
                                                    senderName: item.sender?.name || "Event",
                                                    preview: `📅 ${parsedRichCard.data.title} (${parsedRichCard.data.whenLabel})`,
                                                    delayMs,
                                                });
                                                BubblyAlert.alert(r.success ? "Reminder Set ⏰" : "Error", r.success ? `Reminder scheduled for ${parsedRichCard.data.title}` : (r.msg || "Failed"));
                                            }}
                                        />
                                    );
                                })()
                            ) : parsedRichCard?.kind === "wyr" ? (
                                (() => {
                                    const remoteVotes = item.cardState?.wyrVotes || {};
                                    const myRemotePick = currentUser?.id ? remoteVotes[currentUser.id] : undefined;
                                    const allVotes = Object.values(remoteVotes);
                                    const voteCounts = {
                                        a: allVotes.filter((v) => v === "A").length,
                                        b: allVotes.filter((v) => v === "B").length,
                                    };
                                    return (
                                        <WyrCardBubble
                                            wyr={parsedRichCard.data}
                                            picked={wyrPick || myRemotePick}
                                            voteCounts={voteCounts}
                                            onPick={(choice) => {
                                                setWyrPick(choice);
                                                if (isNotesToSelf || !item.conversationId) {
                                                    setLocalWyrPick(item.id, choice);
                                                } else {
                                                    interactRichCard({
                                                        messageId: item.id,
                                                        conversationId: item.conversationId,
                                                        cardKind: "wyr",
                                                        value: choice,
                                                    });
                                                }
                                            }}
                                        />
                                    );
                                })()
                            ) : item.content ? (
                                <FormattedText
                                    content={item.content}
                                    size={computedFontSize}
                                    searchHighlight={searchHighlight}
                                />
                            ) : null}

                            {/* ── Translation Box (Feature 19) ── */}
                            {translatedText ? (
                                <View style={styles.translationBox}>
                                    <View style={styles.translationHeader}>
                                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                                            <Icons.Translate size={verticalScale(12)} color={colors.primaryDark} weight="bold" />
                                            <Typo size={11} fontWeight="700" color={colors.neutral800}>{selectedTargetLang.label} Translation</Typo>
                                        </View>
                                        <TouchableOpacity onPress={() => setShowOriginal(prev => !prev)} activeOpacity={0.7}>
                                            <Typo size={10} color={colors.primaryDark} fontWeight="600">
                                                {showOriginal ? "Show translation" : "Show original"}
                                            </Typo>
                                        </TouchableOpacity>
                                    </View>
                                    <Typo size={13} color={colors.neutral800} style={{ fontStyle: showOriginal ? 'italic' : 'normal' }}>
                                        {showOriginal ? item.content : translatedText}
                                    </Typo>
                                </View>
                            ) : null}

                            {/* ── Link Preview Card ── */}
                            {detectedUrl && (
                                <LinkPreviewCard url={detectedUrl} />
                            )}

                            {/* ── Smart Action Chips (Copy Code / Copy Link) ── */}
                            {(detectedCodeSnippet || detectedUrl) && (
                                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
                                    {detectedCodeSnippet && (
                                        <TouchableOpacity
                                            activeOpacity={0.75}
                                            onPress={async () => {
                                                hapticTap("medium");
                                                await Clipboard.setStringAsync(detectedCodeSnippet).catch(() => {});
                                                setShowToast(true);
                                                if (pendingTimerRef.current) clearTimeout(pendingTimerRef.current);
                                                pendingTimerRef.current = setTimeout(() => setShowToast(false), 1800);
                                            }}
                                            style={{
                                                flexDirection: 'row',
                                                alignItems: 'center',
                                                gap: 4,
                                                backgroundColor: 'rgba(0,0,0,0.06)',
                                                paddingHorizontal: 8,
                                                paddingVertical: 3,
                                                borderRadius: radius.full,
                                            }}
                                        >
                                            <Icons.Code size={11} color={colors.neutral700} weight="bold" />
                                            <Typo size={10.5} fontWeight="700" color={colors.neutral700}>Copy Code</Typo>
                                        </TouchableOpacity>
                                    )}
                                    {detectedUrl && (
                                        <TouchableOpacity
                                            activeOpacity={0.75}
                                            onPress={async () => {
                                                hapticTap("medium");
                                                await Clipboard.setStringAsync(detectedUrl).catch(() => {});
                                                setShowToast(true);
                                                if (pendingTimerRef.current) clearTimeout(pendingTimerRef.current);
                                                pendingTimerRef.current = setTimeout(() => setShowToast(false), 1800);
                                            }}
                                            style={{
                                                flexDirection: 'row',
                                                alignItems: 'center',
                                                gap: 4,
                                                backgroundColor: 'rgba(0,0,0,0.06)',
                                                paddingHorizontal: 8,
                                                paddingVertical: 3,
                                                borderRadius: radius.full,
                                            }}
                                        >
                                            <Icons.LinkSimple size={11} color={colors.neutral700} weight="bold" />
                                            <Typo size={10.5} fontWeight="700" color={colors.neutral700}>Copy Link</Typo>
                                        </TouchableOpacity>
                                    )}
                                </View>
                            )}

                            {/* ── Time + edited ── */}
                            <View style={styles.timeRow}>
                                {(item.isSilent || isLocalSilent) && (
                                    <Icons.BellSlash size={verticalScale(11)} color={colors.neutral500} weight="bold" />
                                )}
                                {item.isSaved && (
                                    <Icons.Star size={verticalScale(11)} color="#eab308" weight="fill" />
                                )}

                                {item.isPinned && (
                                    <Icons.PushPin size={verticalScale(11)} color={colors.primaryDark} weight="fill" />
                                )}

                                {item.isEdited && (
                                    <Typo
                                        size={10}
                                        color={isMe ? colors.neutral500 : colors.neutral400}
                                        fontWeight="400"
                                    >
                                        edited
                                    </Typo>
                                )}

                                <Typo
                                    style={styles.timeStamp}
                                    size={10}
                                    fontWeight="500"
                                    color={isMe ? colors.neutral600 : colors.neutral500}
                                >
                                    {formattedTime}
                                </Typo>

                                {isMe && (
                                    <DeliveryStatusIcon status={deliveryStatus} />
                                )}
                            </View>
                        </Pressable>
                    )}

                    {isSelectionMode && (
                        <Pressable
                            onPress={() => onToggleSelect?.(item.id)}
                            style={[StyleSheet.absoluteFill, { zIndex: 25 }]}
                        />
                    )}

                    {/* ── Reaction bar ── */}
                    {reactions.length > 0 && (
                        <ReactionBar
                            reactions={reactions}
                            isMe={isMe}
                            currentUserId={currentUser?.id || ""}
                            onPress={handleReactionPill}
                        />
                    )}
                </View>
            </RNAnimated.View>
        </View>

            {/* ── Image Viewer (Regular + View Once) ── */}
            {(isImageMessage || (isViewOnce && (!isViewOnceOpened || isViewOnceSessionOpen))) && !!(item.attachement || item.attachmentMeta?.url) && (
                <ImageViewing
                    images={[{ uri: (item.attachement || item.attachmentMeta?.url)! }]}
                    imageIndex={0}
                    visible={showImageViewer}
                    onRequestClose={() => {
                        setShowImageViewer(false);
                        setIsViewOnceSessionOpen(false);
                    }}
                    swipeToCloseEnabled
                    doubleTapToZoomEnabled
                    FooterComponent={() => (
                        <ImageViewerFooter senderName={isMe ? "You" : (item?.sender?.name || "Unknown")} time={moment(item.createdAt).format("MMM D, YYYY • h:mm A")} />
                    )}
                />
            )}

            {/* ── Emoji Grid ── */}
            <EmojiGridPopup visible={showEmojiGrid} onSelect={handleEmojiSelect} onClose={() => setShowEmojiGrid(false)} currentUserReaction={currentUserReaction} />

            {/* ── Edit Modal ── */}
            <EditMessageModal visible={showEditModal} initialContent={item.content || ""} onSave={handleEditSave} onClose={() => setShowEditModal(false)} />

            {/* ── Action Sheet ── */}
            {!isPollMessage && (
                <Modal visible={showActions} transparent animationType="none" onRequestClose={handleDismiss} statusBarTranslucent>
                    <TouchableWithoutFeedback onPress={handleDismiss}>
                        <Animated.View entering={FadeIn.duration(200)} exiting={FadeOut.duration(150)} style={styles.modalOverlay}>
                            <TouchableWithoutFeedback>
                                <Animated.View
                                    entering={FadeInUp.duration(250).springify()}
                                    exiting={FadeOutDown.duration(150)}
                                    style={[
                                        styles.actionSheet,
                                        {
                                            maxHeight: "75%",
                                            paddingBottom: Math.max(insets.bottom, spacingY._20) + spacingY._8,
                                        },
                                    ]}
                                >
                                    <ScrollView showsVerticalScrollIndicator={false} bounces={false}>
                                    {/* ── Quick Reactions ── */}
                                    <View style={styles.quickReactWrap}>
                                        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.quickReactScroll}>
                                            {[...favoriteReactions, ...EMOJI_CATEGORIES[0].emojis.filter(e => !favoriteReactions.includes(e))].map(emoji => {
                                                const isSelected = currentUserReaction === emoji;
                                                return (
                                                    <TouchableOpacity key={emoji} onPress={() => handleQuickEmoji(emoji)} activeOpacity={0.65} style={[styles.quickEmojiBtn, isSelected && styles.quickEmojiBtnActive]}>
                                                        <Typo size={24}>{emoji}</Typo>
                                                    </TouchableOpacity>
                                                );
                                            })}
                                        </ScrollView>
                                        <TouchableOpacity onPress={handleOpenEmojiGrid} activeOpacity={0.7} style={styles.moreBtn}>
                                            <Icons.DotsThree size={verticalScale(20)} color={colors.neutral700} weight="bold" />
                                        </TouchableOpacity>
                                    </View>

                                    {/* ── Previews ── */}
                                    {item.content ? <View style={styles.previewBox}><Typo size={13} color={colors.neutral500} textProps={{ numberOfLines: 2 }}>{item.content}</Typo></View> : null}
                                    {isVoiceMessage && <View style={styles.previewBox}><Typo size={13} color={colors.neutral500}>🎤 Voice message · {formatDuration(item.voiceDuration || 0)}</Typo></View>}
                                    {isCallMessage && item.callMeta && (
                                        <View style={styles.previewBox}>
                                            <Typo size={13} color={colors.neutral500}>
                                                {item.callMeta.kind === "video" ? "📹 Video call" : "📞 Voice call"}
                                                {item.callMeta.status === "missed" ? " · Missed" : item.callMeta.duration ? ` · ${formatDuration(item.callMeta.duration)}` : ""}
                                            </Typo>
                                        </View>
                                    )}
                                    {isFileMessage && item.attachmentMeta && (
                                        <View style={styles.previewBox}>
                                            <Typo size={13} color={colors.neutral500} textProps={{ numberOfLines: 1 }}>
                                                {getFileIcon(item.attachmentMeta.mimeType)} {item.attachmentMeta.name} · {formatFileSize(item.attachmentMeta.size)}
                                            </Typo>
                                        </View>
                                    )}

                                    <View style={styles.sheetDivider} />

                                    {/* ── Reply ── */}
                                    <TouchableOpacity style={styles.actionRow} onPress={handleReply} activeOpacity={0.7}>
                                        <View style={styles.actionIconWrap}><Icons.ArrowBendUpLeft size={verticalScale(18)} color={colors.neutral700} weight="regular" /></View>
                                        <Typo size={15} fontWeight="500" color={colors.neutral800}>Reply</Typo>
                                    </TouchableOpacity>

                                    {/* ── Forward ── */}
                                    <TouchableOpacity style={styles.actionRow} onPress={handleForward} activeOpacity={0.7}>
                                        <View style={styles.actionIconWrap}><Icons.ArrowBendUpRight size={verticalScale(18)} color={colors.neutral700} weight="regular" /></View>
                                        <Typo size={15} fontWeight="500" color={colors.neutral800}>Forward</Typo>
                                    </TouchableOpacity>

                                    {/* ── Star / Unstar ── */}
                                    <TouchableOpacity style={styles.actionRow} onPress={handleToggleStar} activeOpacity={0.7}>
                                        <View style={styles.actionIconWrap}>
                                            <Icons.Star size={verticalScale(18)} color={item.isSaved ? "#eab308" : colors.neutral700} weight={item.isSaved ? "fill" : "regular"} />
                                        </View>
                                        <Typo size={15} fontWeight="500" color={colors.neutral800}>{item.isSaved ? "Unstar Message" : "Star Message"}</Typo>
                                    </TouchableOpacity>

                                    {/* ── Pin / Unpin ── */}
                                    <TouchableOpacity style={styles.actionRow} onPress={handlePinToggle} activeOpacity={0.7}>
                                        <View style={styles.actionIconWrap}>
                                            <Icons.PushPin size={verticalScale(18)} color={item.isPinned ? colors.primaryDark : colors.neutral700} weight={item.isPinned ? "fill" : "regular"} />
                                        </View>
                                        <Typo size={15} fontWeight="500" color={colors.neutral800}>{item.isPinned ? "Unpin Message" : "Pin Message"}</Typo>
                                    </TouchableOpacity>

                                    {/* ── Edit ── */}
                                    {isMe && !isVoiceMessage && !isFileMessage && !isCallMessage && item.content ? (
                                        <TouchableOpacity style={styles.actionRow} onPress={handleEdit} activeOpacity={0.7}>
                                            <View style={styles.actionIconWrap}><Icons.PencilSimple size={verticalScale(18)} color={colors.neutral700} weight="regular" /></View>
                                            <Typo size={15} fontWeight="500" color={colors.neutral800}>Edit Message</Typo>
                                        </TouchableOpacity>
                                    ) : null}

                                    {/* ── Copy ── */}
                                    {item.content && !isVoiceMessage && !isCallMessage ? (
                                        <TouchableOpacity style={styles.actionRow} onPress={handleCopy} activeOpacity={0.7}>
                                            <View style={styles.actionIconWrap}><Icons.Copy size={verticalScale(18)} color={colors.neutral700} weight="regular" /></View>
                                            <Typo size={15} fontWeight="500" color={colors.neutral800}>Copy Text</Typo>
                                        </TouchableOpacity>
                                    ) : null}

                                    {/* ── Translate (Feature 19) ── */}
                                    {item.content && !isVoiceMessage && !isCallMessage ? (
                                        <TouchableOpacity style={styles.actionRow} onPress={handleTranslate} activeOpacity={0.7}>
                                            <View style={styles.actionIconWrap}><Icons.Translate size={verticalScale(18)} color={colors.neutral700} weight="regular" /></View>
                                            <Typo size={15} fontWeight="500" color={colors.neutral800}>{translatedText ? "Re-translate" : "Translate Message"}</Typo>
                                        </TouchableOpacity>
                                    ) : null}

                                    {/* ── Remind Me Alarm ── */}
                                    <TouchableOpacity
                                        style={styles.actionRow}
                                        activeOpacity={0.7}
                                        onPress={() => {
                                            handleDismiss();
                                            const preview = item.content || (isVoiceMessage ? "Voice message" : "Shared attachment");
                                            if (pendingTimerRef.current) clearTimeout(pendingTimerRef.current);
                                            pendingTimerRef.current = setTimeout(() => {
                                                BubblyAlert.alert(
                                                    "⏰ Set Message Reminder",
                                                    "When should Bydrop remind you about this message?",
                                                    [
                                                        {
                                                            text: "In 15 Minutes",
                                                            onPress: async () => {
                                                                const r = await scheduleMessageReminder({
                                                                    messageId: item.id,
                                                                    conversationId: item.conversationId,
                                                                    senderName: item.sender?.name || "Contact",
                                                                    preview,
                                                                    delayMs: 15 * 60 * 1000,
                                                                });
                                                                BubblyAlert.alert(r.success ? "Reminder Set ⏰" : "Error", r.success ? "We'll remind you in 15 minutes." : (r.msg || "Failed"));
                                                            },
                                                        },
                                                        {
                                                            text: "In 1 Hour",
                                                            onPress: async () => {
                                                                const r = await scheduleMessageReminder({
                                                                    messageId: item.id,
                                                                    conversationId: item.conversationId,
                                                                    senderName: item.sender?.name || "Contact",
                                                                    preview,
                                                                    delayMs: 60 * 60 * 1000,
                                                                });
                                                                BubblyAlert.alert(r.success ? "Reminder Set ⏰" : "Error", r.success ? "We'll remind you in 1 hour." : (r.msg || "Failed"));
                                                            },
                                                        },
                                                        {
                                                            text: "Tomorrow 9:00 AM",
                                                            onPress: async () => {
                                                                const now = new Date();
                                                                const tmr = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 9, 0, 0);
                                                                const r = await scheduleMessageReminder({
                                                                    messageId: item.id,
                                                                    conversationId: item.conversationId,
                                                                    senderName: item.sender?.name || "Contact",
                                                                    preview,
                                                                    delayMs: Math.max(60000, tmr.getTime() - now.getTime()),
                                                                });
                                                                BubblyAlert.alert(r.success ? "Reminder Set ⏰" : "Error", r.success ? "Reminder scheduled for tomorrow 9:00 AM." : (r.msg || "Failed"));
                                                            },
                                                        },
                                                        { text: "Cancel", style: "cancel" },
                                                    ]
                                                );
                                            }, 100);
                                        }}
                                    >
                                        <View style={styles.actionIconWrap}><Icons.Alarm size={verticalScale(18)} color={colors.primaryDark} weight="bold" /></View>
                                        <Typo size={15} fontWeight="500" color={colors.neutral800}>Remind Me About This</Typo>
                                    </TouchableOpacity>

                                    {/* ── Multi-Select ── */}
                                    {onEnterSelectionMode && (
                                        <TouchableOpacity
                                            style={styles.actionRow}
                                            activeOpacity={0.7}
                                            onPress={() => {
                                                handleDismiss();
                                                onEnterSelectionMode(item.id);
                                            }}
                                        >
                                            <View style={styles.actionIconWrap}><Icons.CheckCircle size={verticalScale(18)} color={colors.neutral700} weight="regular" /></View>
                                            <Typo size={15} fontWeight="500" color={colors.neutral800}>Select Messages</Typo>
                                        </TouchableOpacity>
                                    )}

                                    {/* ── View Image ── */}
                                    {isImageMessage ? (
                                        <TouchableOpacity style={styles.actionRow} activeOpacity={0.7} onPress={() => { handleDismiss(); if (pendingTimerRef.current) clearTimeout(pendingTimerRef.current); pendingTimerRef.current = setTimeout(() => setShowImageViewer(true), 200); }}>
                                            <View style={styles.actionIconWrap}><Icons.ArrowsOut size={verticalScale(18)} color={colors.neutral700} weight="regular" /></View>
                                            <Typo size={15} fontWeight="500" color={colors.neutral800}>View Image</Typo>
                                        </TouchableOpacity>
                                    ) : null}

                                    {/* ── Save / Open Image ── */}
                                    {isImageMessage && !isStickerMessage ? (
                                        <TouchableOpacity
                                            style={styles.actionRow}
                                            activeOpacity={0.7}
                                            onPress={() => {
                                                handleDismiss();
                                                const url = item.attachement || item.attachmentMeta?.url;
                                                if (url && isSafeExternalUrl(url)) {
                                                    Linking.openURL(url).catch(() => BubblyAlert.alert("Error", "Could not open image."));
                                                } else {
                                                    BubblyAlert.alert("Unavailable", "Cannot open this image URL.");
                                                }
                                            }}
                                        >
                                            <View style={styles.actionIconWrap}><Icons.ArrowSquareOut size={verticalScale(18)} color={colors.neutral700} weight="regular" /></View>
                                            <Typo size={15} fontWeight="500" color={colors.neutral800}>Open in Browser</Typo>
                                        </TouchableOpacity>
                                    ) : null}

                                    {/* ── Open File ── */}
                                    {isFileMessage ? (
                                        <TouchableOpacity style={styles.actionRow} activeOpacity={0.7} onPress={() => { handleDismiss(); handleOpenFile(); }}>
                                            <View style={styles.actionIconWrap}><Icons.ArrowSquareOut size={verticalScale(18)} color={colors.neutral700} weight="regular" /></View>
                                            <Typo size={15} fontWeight="500" color={colors.neutral800}>Open File</Typo>
                                        </TouchableOpacity>
                                    ) : null}

                                    <View style={styles.sheetDivider} />

                                    {/* ── Report Message ── */}
                                    {!isMe && !isNotesToSelf && !item.isDeleted && onReportMessage ? (
                                        <TouchableOpacity
                                            style={styles.actionRow}
                                            activeOpacity={0.7}
                                            onPress={() => {
                                                handleDismiss();
                                                if (pendingTimerRef.current) clearTimeout(pendingTimerRef.current);
                                                pendingTimerRef.current = setTimeout(() => onReportMessage(item), 120);
                                            }}
                                        >
                                            <View style={[styles.actionIconWrap, styles.deleteIconWrap]}>
                                                <Icons.Flag size={verticalScale(18)} color={colors.rose} weight="regular" />
                                            </View>
                                            <Typo size={15} fontWeight="500" color={colors.rose}>Report Message</Typo>
                                        </TouchableOpacity>
                                    ) : null}

                                    {/* ── Delete ── */}
                                    {isMe ? (
                                        <TouchableOpacity style={styles.actionRow} onPress={handleDelete} activeOpacity={0.7}>
                                            <View style={[styles.actionIconWrap, styles.deleteIconWrap]}><Icons.Trash size={verticalScale(18)} color={colors.rose} weight="regular" /></View>
                                            <Typo size={15} fontWeight="500" color={colors.rose}>Delete Message</Typo>
                                        </TouchableOpacity>
                                    ) : null}

                                    <View style={styles.sheetDivider} />

                                    {/* ── Cancel ── */}
                                    <TouchableOpacity style={styles.cancelRow} onPress={handleDismiss} activeOpacity={0.7}>
                                        <Typo size={15} fontWeight="600" color={colors.neutral400}>Cancel</Typo>
                                    </TouchableOpacity>
                                    </ScrollView>
                                </Animated.View>
                            </TouchableWithoutFeedback>
                        </Animated.View>
                    </TouchableWithoutFeedback>
                </Modal>
            )}

            {/* ── Toast ── */}
            {showToast && (
                <Animated.View entering={FadeIn.duration(200)} exiting={FadeOut.duration(300)} style={styles.toast}>
                    <Icons.Check size={verticalScale(14)} color={colors.white} weight="bold" />
                    <Typo size={13} fontWeight="600" color={colors.white}>Copied to clipboard</Typo>
                </Animated.View>
            )}
        </>
    );
};

export default React.memo(MessageItem, (prev, next) => {
    return (
        prev.item.id === next.item.id &&
        prev.item.type === next.item.type &&
        prev.item.content === next.item.content &&
        prev.item.attachement === next.item.attachement &&
        prev.item.attachmentMeta?.url === next.item.attachmentMeta?.url &&
        prev.item.attachmentMeta?.isSticker === next.item.attachmentMeta?.isSticker &&
        prev.item.voiceUrl === next.item.voiceUrl &&
        prev.item.voiceDuration === next.item.voiceDuration &&
        prev.item.transcript === next.item.transcript &&
        prev.item.isDeleted === next.item.isDeleted &&
        prev.item.isEdited === next.item.isEdited &&
        prev.item.isSaved === next.item.isSaved &&
        prev.item.isPinned === next.item.isPinned &&
        prev.item.isForwarded === next.item.isForwarded &&
        prev.item.callMeta?.status === next.item.callMeta?.status &&
        prev.item.callMeta?.duration === next.item.callMeta?.duration &&
        prev.item.reactions === next.item.reactions &&
        prev.item.reactions?.length === next.item.reactions?.length &&
        prev.item.poll === next.item.poll &&
        prev.item.poll?.isClosed === next.item.poll?.isClosed &&
        prev.item.viewOnceOpenedBy?.length === next.item.viewOnceOpenedBy?.length &&
        prev.deliveryStatus === next.deliveryStatus &&
        prev.searchHighlight === next.searchHighlight &&
        prev.isTargetHighlight === next.isTargetHighlight &&
        prev.customBubbleMine === next.customBubbleMine &&
        prev.customBubbleOther === next.customBubbleOther &&
        prev.isDirect === next.isDirect &&
        prev.isSelectionMode === next.isSelectionMode &&
        prev.isSelected === next.isSelected &&
        prev.bubbleCornerStyle === next.bubbleCornerStyle &&
        prev.chatFontScale === next.chatFontScale &&
        prev.item.checklist === next.item.checklist &&
        prev.item.cardState === next.item.cardState &&
        prev.item.isSilent === next.item.isSilent &&
        prev.item.isEncrypted === next.item.isEncrypted &&
        prev.item.location?.latitude === next.item.location?.latitude &&
        prev.item.location?.longitude === next.item.location?.longitude &&
        prev.item.attachmentMeta?.stickerCaption === next.item.attachmentMeta?.stickerCaption &&
        prev.item.attachmentMeta?.stickerShape === next.item.attachmentMeta?.stickerShape &&
        prev.item.attachmentMeta?.size === next.item.attachmentMeta?.size &&
        prev.item.attachmentMeta?.name === next.item.attachmentMeta?.name &&
        prev.isNotesToSelf === next.isNotesToSelf &&
        prev.item.replyTo?.id === next.item.replyTo?.id &&
        prev.item.replyTo?.content === next.item.replyTo?.content
    );
});

const styles = StyleSheet.create({
    stickerBubbleWrap: {
        paddingVertical: verticalScale(2),
        gap: verticalScale(4),
    },
    stickerMetaPill: {
        flexDirection: "row",
        alignItems: "center",
        gap: 4,
        backgroundColor: "rgba(255,255,255,0.88)",
        paddingHorizontal: scale(8),
        paddingVertical: 2,
        borderRadius: radius.full,
    },
    stickerTimePill: {
        flexDirection: "row",
        alignItems: "center",
        gap: 4,
        backgroundColor: "rgba(255,255,255,0.88)",
        paddingHorizontal: scale(8),
        paddingVertical: 2,
        borderRadius: radius.full,
    },
    translationBox: {
        backgroundColor: "rgba(255,255,255,0.75)",
        borderRadius: radius._10,
        padding: spacingX._7,
        marginTop: spacingY._5,
        gap: 3,
        borderWidth: 1,
        borderColor: "rgba(0,0,0,0.06)",
    },
    translationHeader: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        borderBottomWidth: 1,
        borderBottomColor: "rgba(0,0,0,0.05)",
        paddingBottom: 3,
        marginBottom: 2,
    },
    swipeContainer: {
        width: "100%",
        position: "relative",
        marginVertical: 1,
    },
    swipeReplyIconWrap: {
        position: "absolute",
        left: scale(8),
        top: "50%",
        marginTop: -verticalScale(15),
        zIndex: 10,
    },
    swipeReplyIconCircle: {
        width: verticalScale(30),
        height: verticalScale(30),
        borderRadius: radius.full,
        backgroundColor: colors.primary,
        alignItems: "center",
        justifyContent: "center",
        shadowColor: colors.primary,
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.35,
        shadowRadius: 5,
        elevation: 3,
    },
    heartBurstWrap: {
        position: "absolute",
        top: "20%",
        alignSelf: "center",
        zIndex: 99,
        shadowColor: "#e11d48",
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.4,
        shadowRadius: 8,
        elevation: 8,
    },
    messageContainer: { flexDirection: "row", gap: spacingX._7, maxWidth: "82%" },
    myMessage: { alignSelf: "flex-end" },
    theirMessage: { alignSelf: "flex-start" },
    bubbleColumn: { flexDirection: "column", flexShrink: 1, minWidth: 0, gap: 2 },
    messageBubble: {
        paddingHorizontal: spacingX._12, paddingVertical: spacingY._8,
        borderRadius: radius._15, gap: spacingY._5, maxWidth: "100%",
        shadowColor: "#000", shadowOffset: { width: 0, height: 1.5 },
        shadowOpacity: 0.05, shadowRadius: 3, elevation: 1.5,
        borderWidth: 1,
    },
    bubblePressed: { opacity: 0.8 },
    myBubble: { backgroundColor: colors.myBubble, borderColor: "rgba(245, 158, 11, 0.22)" },
    theirBubble: { backgroundColor: colors.otherBubble, borderColor: colors.cardBorderSubtle },
    myBubbleRadius: { borderBottomRightRadius: radius._4 },
    theirBubbleRadius: { borderBottomLeftRadius: radius._4 },
    senderName: { marginBottom: spacingY._5 },
    forwardedRow: { flexDirection: "row", alignItems: "center", gap: 3, marginBottom: spacingY._3 },
    attachement: { height: verticalScale(180), width: verticalScale(180), borderRadius: radius._10 },
    zoomHint: {
        position: "absolute", bottom: verticalScale(8), right: verticalScale(8),
        backgroundColor: "rgba(0,0,0,0.45)", borderRadius: radius.full, padding: 5,
    },
    hdBadge: {
        position: 'absolute',
        top: verticalScale(8),
        left: scale(8),
        backgroundColor: 'rgba(0,0,0,0.65)',
        borderRadius: radius._5,
        paddingHorizontal: scale(5),
        paddingVertical: verticalScale(1),
    },
    targetHighlight: {
        backgroundColor: 'rgba(234, 179, 8, 0.25)',
        borderRadius: radius._15,
        padding: 4,
    },
    messageAvatar: { alignSelf: "flex-end" },
    timeRow: { flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: spacingX._5, marginTop: spacingY._5 },
    deliveryStatus: {
        alignItems: "center",
        justifyContent: "center",
        marginLeft: -2,
    },
    timeStamp: { opacity: 0.75 },
    deletedBubble: { backgroundColor: colors.neutral100, borderWidth: 1, borderColor: colors.neutral200, borderStyle: "dashed" },
    deletedContent: { flexDirection: "row", alignItems: "center", gap: spacingX._7 },
    deletedText: { fontStyle: "italic" },
    quickReactWrap: {
        flexDirection: "row", alignItems: "center",
        backgroundColor: colors.neutral50, borderRadius: radius._15,
        borderWidth: 1, borderColor: colors.neutral200,
        marginBottom: spacingY._10, paddingVertical: spacingY._7,
        paddingLeft: spacingX._5, paddingRight: spacingX._7, gap: spacingX._5,
    },
    quickReactScroll: { flexDirection: "row", gap: spacingX._3, paddingHorizontal: spacingX._3 },
    quickEmojiBtn: { width: scale(40), height: scale(40), borderRadius: radius._10, alignItems: "center", justifyContent: "center" },
    quickEmojiBtnActive: { backgroundColor: colors.primaryLight, borderWidth: 1.5, borderColor: colors.primary },
    moreBtn: { width: scale(40), height: scale(40), borderRadius: radius._10, backgroundColor: colors.neutral200, alignItems: "center", justifyContent: "center", flexShrink: 0 },
    modalOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.4)", justifyContent: "flex-end" },
    actionSheet: {
        backgroundColor: colors.white, borderTopLeftRadius: radius._30,
        borderTopRightRadius: radius._30, borderCurve: "continuous",
        paddingTop: spacingY._20, paddingBottom: spacingY._35,
        paddingHorizontal: spacingX._20, gap: spacingY._5,
    },
    previewBox: { backgroundColor: colors.neutral100, borderRadius: radius._12, paddingHorizontal: spacingX._15, paddingVertical: spacingY._12, marginBottom: spacingY._5 },
    sheetDivider: { height: 1, backgroundColor: colors.neutral100, marginVertical: spacingY._5 },
    actionRow: { flexDirection: "row", alignItems: "center", gap: spacingX._15, paddingVertical: spacingY._12, paddingHorizontal: spacingX._5, borderRadius: radius._12 },
    actionIconWrap: { width: scale(36), height: scale(36), borderRadius: radius._10, backgroundColor: colors.neutral100, alignItems: "center", justifyContent: "center" },
    deleteIconWrap: { backgroundColor: "#fef2f2" },
    cancelRow: { alignItems: "center", paddingVertical: spacingY._12 },
    toast: {
        position: "absolute", bottom: verticalScale(80), alignSelf: "center",
        backgroundColor: colors.neutral800, flexDirection: "row", alignItems: "center",
        gap: spacingX._7, paddingHorizontal: spacingX._15, paddingVertical: spacingY._10,
        borderRadius: radius.full, shadowColor: colors.black,
        shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.2, shadowRadius: 8, elevation: 6,
    },
});