import React, { useEffect, useId, useRef, useState } from "react";
import {
    ActivityIndicator,
    KeyboardAvoidingView,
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
import * as ImagePicker from "expo-image-picker";
import * as Icons from "phosphor-react-native";
import Svg, { ClipPath, Defs, Image as SvgImage, Path } from "react-native-svg";
import { colors, radius, spacingX, spacingY } from "../constants/theme";
import { scale, verticalScale } from "../utils/styling";
import { hapticTap } from "../utils/haptics";
import {
    addStickerToPack,
    CustomStickerPack,
    MAX_STICKER_BYTES,
    StickerShapeMask,
} from "../utils/stickerStorage";
import Typo from "./Typo";
import { BubblyAlert } from "./BubblyAlert";

const SHAPE_OPTIONS: Array<{ key: StickerShapeMask; label: string }> = [
    { key: "circle", label: "Circle" },
    { key: "rounded", label: "Rounded" },
    { key: "squircle", label: "Squircle" },
    { key: "star", label: "Star" },
    { key: "heart", label: "Heart" },
];

const CAPTION_COLORS = ["#ffffff", "#1c1917", "#f59e0b", "#ef4444", "#10b981", "#38bdf8"];

function getShapePath(shape: StickerShapeMask): string {
    switch (shape) {
        case "circle":
            return "M 50,2 A 48,48 0 1,1 49.99,2 Z";
        case "rounded":
            return "M 18,2 L 82,2 A 16,16 0 0,1 98,18 L 98,82 A 16,16 0 0,1 82,98 L 18,98 A 16,16 0 0,1 2,82 L 2,18 A 16,16 0 0,1 18,2 Z";
        case "squircle":
            return "M 50,2 C 88,2 98,12 98,50 C 98,88 88,98 50,98 C 12,98 2,88 2,50 C 2,12 12,2 50,2 Z";
        case "star":
            return "M 50,4 L 62.5,33.5 L 95,36.5 L 70,58 L 77.5,90 L 50,73 L 22.5,90 L 30,58 L 5,36.5 L 37.5,33.5 Z";
        case "heart":
            return "M 50,90 C 50,90 6,62 6,32 C 6,16 19,6 33,6 C 42,6 48,11 50,17 C 52,11 58,6 67,6 C 81,6 94,16 94,32 C 94,62 50,90 50,90 Z";
        default:
            return "M 18,2 L 82,2 A 16,16 0 0,1 98,18 L 98,82 A 16,16 0 0,1 82,98 L 18,98 A 16,16 0 0,1 2,82 L 2,18 A 16,16 0 0,1 18,2 Z";
    }
}

export const StickerMaskedView = ({
    uri,
    shape = "rounded",
    size = 120,
    caption,
    captionColor = "#ffffff",
    captionOutline = true,
}: {
    uri: string;
    shape?: StickerShapeMask;
    size?: number;
    caption?: string;
    captionColor?: string;
    captionOutline?: boolean;
}) => {
    const reactId = useId().replace(/[^a-zA-Z0-9]/g, "");
    const clipId = `stickerClip_${reactId}`;
    const d = getShapePath(shape);

    return (
        <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
            <Svg width={size} height={size} viewBox="0 0 100 100">
                <Defs>
                    <ClipPath id={clipId}>
                        <Path d={d} />
                    </ClipPath>
                </Defs>
                <SvgImage
                    x="0"
                    y="0"
                    width="100"
                    height="100"
                    href={{ uri }}
                    preserveAspectRatio="xMidYMid slice"
                    clipPath={`url(#${clipId})`}
                />
                <Path
                    d={d}
                    fill="none"
                    stroke="rgba(255,255,255,0.85)"
                    strokeWidth="2.4"
                />
            </Svg>
            {!!caption?.trim() && (
                <View style={styles.captionOverlay} pointerEvents="none">
                    <Typo
                        size={Math.max(10, Math.round(size * 0.11))}
                        fontWeight="900"
                        color={captionColor}
                        textProps={{ numberOfLines: 1 }}
                        style={{
                            textAlign: "center",
                            textShadowColor: captionOutline ? "rgba(0,0,0,0.88)" : "transparent",
                            textShadowOffset: { width: 0, height: 1 },
                            textShadowRadius: captionOutline ? 4 : 0,
                        }}
                    >
                        {caption.trim()}
                    </Typo>
                </View>
            )}
        </View>
    );
};

export const StickerStudioModal = ({
    visible,
    packs,
    defaultPackId,
    onClose,
    onSaved,
}: {
    visible: boolean;
    packs: CustomStickerPack[];
    defaultPackId?: string;
    onClose: () => void;
    onSaved: (nextPacks: CustomStickerPack[], selectedPackId: string) => void;
}) => {
    const insets = useSafeAreaInsets();
    const [imageUri, setImageUri] = useState<string | null>(null);
    const [mimeType, setMimeType] = useState("image/jpeg");
    const [imageSize, setImageSize] = useState(0);
    const [shape, setShape] = useState<StickerShapeMask>("squircle");
    const [caption, setCaption] = useState("");
    const [captionColor, setCaptionColor] = useState(CAPTION_COLORS[0]);
    const [captionOutline, setCaptionOutline] = useState(true);
    const [targetPackId, setTargetPackId] = useState(defaultPackId || packs[0]?.id || "pack_default");
    const [saving, setSaving] = useState(false);
    const wasVisibleRef = useRef(visible);

    useEffect(() => {
        if (visible && !wasVisibleRef.current) {
            setImageUri(null);
            setImageSize(0);
            setShape("squircle");
            setCaption("");
            setCaptionColor(CAPTION_COLORS[0]);
            setCaptionOutline(true);
            setTargetPackId(defaultPackId || packs[0]?.id || "pack_default");
            setSaving(false);
        }
        wasVisibleRef.current = visible;
    }, [visible, defaultPackId, packs]);

    const handlePickPhoto = async () => {
        hapticTap("medium");
        try {
            const res = await ImagePicker.launchImageLibraryAsync({
                mediaTypes: ["images"],
                allowsEditing: true,
                aspect: [1, 1],
                quality: 0.65,
                base64: true,
            });
            if (res.canceled || !res.assets?.length) return;
            const asset = res.assets[0];
            const mime = asset.mimeType || "image/jpeg";
            if (asset.base64) {
                const byteEstimate = Math.floor((asset.base64.length * 3) / 4);
                if (byteEstimate > MAX_STICKER_BYTES) {
                    BubblyAlert.alert("Sticker Too Large", "Choose a smaller or cropped image under 2 MB.");
                    return;
                }
                setImageUri(`data:${mime};base64,${asset.base64}`);
                setMimeType(mime);
                setImageSize(byteEstimate);
            } else if (asset.uri) {
                if (asset.fileSize && asset.fileSize > MAX_STICKER_BYTES) {
                    BubblyAlert.alert("Sticker Too Large", "Choose a smaller image under 2 MB.");
                    return;
                }
                setImageUri(asset.uri);
                setMimeType(mime);
                setImageSize(asset.fileSize || 0);
            }
            hapticTap("success");
        } catch {
            hapticTap("error");
            BubblyAlert.alert("Sticker Studio", "Could not open your photo library.");
        }
    };

    const handleSave = async () => {
        if (!imageUri || saving) return;
        setSaving(true);
        hapticTap("heavy");
        try {
            const res = await addStickerToPack(targetPackId, {
                imageUri,
                shape,
                caption: caption.trim().slice(0, 24),
                captionColor,
                captionOutline,
                mimeType,
                size: imageSize,
            });
            if (!res.ok) {
                hapticTap("error");
                BubblyAlert.alert("Sticker Limit", res.msg || "Could not save sticker.");
                return;
            }
            hapticTap("celebration");
            onSaved(res.packs, res.sticker?.packId || targetPackId);
            onClose();
        } catch {
            hapticTap("error");
            BubblyAlert.alert("Error", "Could not save custom sticker.");
        } finally {
            setSaving(false);
        }
    };

    return (
        <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
            <KeyboardAvoidingView
                style={styles.overlay}
                behavior={Platform.OS === "ios" ? "padding" : undefined}
            >
                <TouchableWithoutFeedback onPress={onClose}>
                    <View style={StyleSheet.absoluteFill} />
                </TouchableWithoutFeedback>

                <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, spacingY._20) }]}>
                    <View style={styles.handle} />
                    <View style={styles.header}>
                        <View style={styles.badgeCircle}>
                            <Icons.Sticker size={18} color={colors.primaryDark} weight="fill" />
                        </View>
                        <View style={{ flex: 1 }}>
                            <Typo size={17} fontWeight="800" color={colors.neutral900}>
                                Photo Sticker Studio
                            </Typo>
                            <Typo size={12} color={colors.neutral500}>
                                Crop & mask custom stickers (max 2 MB, saved on device)
                            </Typo>
                        </View>
                        <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
                            <Icons.X size={18} color={colors.neutral600} weight="bold" />
                        </TouchableOpacity>
                    </View>

                    <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
                        <View style={styles.previewStage}>
                            {imageUri ? (
                                <StickerMaskedView
                                    uri={imageUri}
                                    shape={shape}
                                    size={136}
                                    caption={caption}
                                    captionColor={captionColor}
                                    captionOutline={captionOutline}
                                />
                            ) : (
                                <TouchableOpacity style={styles.pickBox} onPress={handlePickPhoto} activeOpacity={0.8}>
                                    <Icons.ImageSquare size={34} color={colors.primaryDark} weight="duotone" />
                                    <Typo size={13} fontWeight="700" color={colors.neutral700} style={{ marginTop: 6 }}>
                                        Pick Photo for Sticker
                                    </Typo>
                                </TouchableOpacity>
                            )}
                            {imageUri && (
                                <TouchableOpacity onPress={handlePickPhoto} style={styles.repickPill}>
                                    <Icons.ArrowsClockwise size={13} color={colors.primaryDark} weight="bold" />
                                    <Typo size={11.5} fontWeight="700" color={colors.primaryDark}>
                                        Change Photo
                                    </Typo>
                                </TouchableOpacity>
                            )}
                        </View>

                        <Typo size={12} fontWeight="700" color={colors.neutral600} style={styles.label}>
                            SHAPE MASK
                        </Typo>
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.rowGap}>
                            {SHAPE_OPTIONS.map((opt) => {
                                const active = shape === opt.key;
                                return (
                                    <TouchableOpacity
                                        key={opt.key}
                                        style={[styles.pill, active && styles.pillActive]}
                                        onPress={() => {
                                            hapticTap("light");
                                            setShape(opt.key);
                                        }}
                                    >
                                        <Typo size={12} fontWeight={active ? "800" : "600"} color={active ? colors.black : colors.neutral700}>
                                            {opt.label}
                                        </Typo>
                                    </TouchableOpacity>
                                );
                            })}
                        </ScrollView>

                        <Typo size={12} fontWeight="700" color={colors.neutral600} style={styles.label}>
                            CAPTION (OPTIONAL)
                        </Typo>
                        <TextInput
                            style={styles.input}
                            placeholder="Short label (e.g. LOL, BRB)..."
                            placeholderTextColor={colors.neutral400}
                            value={caption}
                            onChangeText={setCaption}
                            maxLength={24}
                        />

                        <View style={styles.colorRow}>
                            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                                {CAPTION_COLORS.map((hex) => (
                                    <TouchableOpacity
                                        key={hex}
                                        onPress={() => setCaptionColor(hex)}
                                        style={[
                                            styles.swatch,
                                            { backgroundColor: hex },
                                            captionColor === hex && styles.swatchActive,
                                        ]}
                                    />
                                ))}
                            </View>
                            <TouchableOpacity
                                onPress={() => setCaptionOutline((v) => !v)}
                                style={[styles.pill, captionOutline && styles.pillActive]}
                            >
                                <Typo size={11.5} fontWeight="700" color={captionOutline ? colors.black : colors.neutral600}>
                                    {captionOutline ? "Outline ON" : "Outline OFF"}
                                </Typo>
                            </TouchableOpacity>
                        </View>

                        {packs.length > 1 && (
                            <>
                                <Typo size={12} fontWeight="700" color={colors.neutral600} style={styles.label}>
                                    SAVE TO PACK
                                </Typo>
                                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.rowGap}>
                                    {packs.map((p) => {
                                        const active = targetPackId === p.id;
                                        return (
                                            <TouchableOpacity
                                                key={p.id}
                                                style={[styles.pill, active && styles.pillActive]}
                                                onPress={() => setTargetPackId(p.id)}
                                            >
                                                <Typo size={12} fontWeight={active ? "800" : "600"} color={active ? colors.black : colors.neutral700}>
                                                    {p.name} ({p.stickers.length}/30)
                                                </Typo>
                                            </TouchableOpacity>
                                        );
                                    })}
                                </ScrollView>
                            </>
                        )}
                    </ScrollView>

                    <TouchableOpacity
                        style={[styles.saveBtn, (!imageUri || saving) && { opacity: 0.55 }]}
                        onPress={handleSave}
                        disabled={!imageUri || saving}
                        activeOpacity={0.85}
                    >
                        {saving ? (
                            <ActivityIndicator size="small" color={colors.black} />
                        ) : (
                            <Typo size={14.5} fontWeight="800" color={colors.black}>
                                Save Sticker to Pack
                            </Typo>
                        )}
                    </TouchableOpacity>
                </View>
            </KeyboardAvoidingView>
        </Modal>
    );
};

const styles = StyleSheet.create({
    overlay: {
        flex: 1,
        backgroundColor: "rgba(0,0,0,0.48)",
        justifyContent: "flex-end",
    },
    sheet: {
        backgroundColor: colors.white,
        borderTopLeftRadius: radius._24,
        borderTopRightRadius: radius._24,
        paddingHorizontal: spacingX._20,
        paddingTop: spacingY._10,
        maxHeight: "88%",
    },
    handle: {
        width: scale(40),
        height: 4,
        borderRadius: 2,
        backgroundColor: colors.neutral200,
        alignSelf: "center",
        marginBottom: spacingY._12,
    },
    header: {
        flexDirection: "row",
        alignItems: "center",
        gap: scale(10),
        marginBottom: spacingY._12,
    },
    badgeCircle: {
        width: scale(36),
        height: scale(36),
        borderRadius: scale(18),
        backgroundColor: colors.primaryLight,
        alignItems: "center",
        justifyContent: "center",
    },
    closeBtn: {
        padding: scale(6),
        borderRadius: radius.full,
        backgroundColor: colors.neutral100,
    },
    previewStage: {
        alignItems: "center",
        justifyContent: "center",
        paddingVertical: spacingY._12,
        backgroundColor: colors.neutral50,
        borderRadius: radius._15,
        borderWidth: 1,
        borderColor: colors.neutral200,
        marginBottom: spacingY._12,
        gap: spacingY._8,
    },
    pickBox: {
        alignItems: "center",
        justifyContent: "center",
        paddingVertical: verticalScale(24),
        paddingHorizontal: scale(20),
    },
    repickPill: {
        flexDirection: "row",
        alignItems: "center",
        gap: 5,
        backgroundColor: colors.primaryLight,
        paddingHorizontal: scale(12),
        paddingVertical: verticalScale(5),
        borderRadius: radius.full,
    },
    captionOverlay: {
        position: "absolute",
        bottom: "10%",
        left: 8,
        right: 8,
        alignItems: "center",
    },
    label: {
        letterSpacing: 0.4,
        marginBottom: spacingY._6,
        marginTop: spacingY._6,
    },
    rowGap: {
        gap: scale(8),
        paddingBottom: spacingY._8,
    },
    pill: {
        paddingHorizontal: scale(12),
        paddingVertical: verticalScale(6),
        borderRadius: radius.full,
        backgroundColor: colors.neutral100,
        borderWidth: 1,
        borderColor: colors.neutral200,
    },
    pillActive: {
        backgroundColor: colors.primary,
        borderColor: colors.primaryDark,
    },
    input: {
        backgroundColor: colors.neutral50,
        borderWidth: 1,
        borderColor: colors.neutral200,
        borderRadius: radius._12,
        paddingHorizontal: spacingX._12,
        paddingVertical: verticalScale(9),
        fontSize: verticalScale(13.5),
        color: colors.neutral900,
        marginBottom: spacingY._10,
    },
    colorRow: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        marginBottom: spacingY._12,
    },
    swatch: {
        width: scale(22),
        height: scale(22),
        borderRadius: scale(11),
        borderWidth: 1.5,
        borderColor: colors.neutral300,
    },
    swatchActive: {
        borderColor: colors.primaryDark,
        borderWidth: 3,
    },
    saveBtn: {
        backgroundColor: colors.primary,
        borderRadius: radius.full,
        paddingVertical: verticalScale(13),
        alignItems: "center",
        marginTop: spacingY._8,
    },
});
