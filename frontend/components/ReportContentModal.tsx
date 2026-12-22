import React, { useEffect, useRef, useState } from "react";
import {
    ActivityIndicator,
    KeyboardAvoidingView,
    Modal,
    Platform,
    ScrollView,
    StyleSheet,
    Switch,
    TextInput,
    TouchableOpacity,
    TouchableWithoutFeedback,
    View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Icons from "phosphor-react-native";
import { colors, radius, spacingX, spacingY } from "../constants/theme";
import { scale, verticalScale } from "../utils/styling";
import { hapticTap } from "../utils/haptics";
import { blockUser, isSocketConnected, reportContent } from "../socket/socketEvents";
import Typo from "./Typo";
import { BubblyAlert } from "./BubblyAlert";

export type ReportTargetType = "user" | "message" | "group";

const REPORT_CATEGORIES: Array<{
    key: "spam" | "harassment" | "hate" | "nudity" | "violence" | "scam" | "other";
    label: string;
}> = [
    { key: "spam", label: "Spam" },
    { key: "harassment", label: "Harassment" },
    { key: "hate", label: "Hate Speech" },
    { key: "nudity", label: "Inappropriate Content" },
    { key: "violence", label: "Violence" },
    { key: "scam", label: "Scam" },
    { key: "other", label: "Other" },
];

export const ReportContentModal = ({
    visible,
    onClose,
    targetType,
    targetUserId,
    targetMessageId,
    targetConversationId,
    targetLabel,
    onReported,
}: {
    visible: boolean;
    onClose: () => void;
    targetType: ReportTargetType;
    targetUserId?: string;
    targetMessageId?: string;
    targetConversationId?: string;
    targetLabel?: string;
    onReported?: () => void;
}) => {
    const insets = useSafeAreaInsets();
    const [category, setCategory] = useState<(typeof REPORT_CATEGORIES)[number]["key"]>("spam");
    const [description, setDescription] = useState("");
    const [alsoBlock, setAlsoBlock] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const wasVisibleRef = useRef(visible);

    useEffect(() => {
        if (visible && !wasVisibleRef.current) {
            setCategory("spam");
            setDescription("");
            setAlsoBlock(false);
            setSubmitting(false);
        }
        wasVisibleRef.current = visible;
    }, [visible]);

    const canBlockUser = Boolean(targetUserId) && targetType !== "group";

    const handleSubmit = async () => {
        if (submitting) return;
        if (!isSocketConnected()) {
            hapticTap("error");
            BubblyAlert.alert("Offline", "Please connect to the internet to submit a report.");
            return;
        }
        setSubmitting(true);
        hapticTap("heavy");
        try {
            await new Promise<void>((resolve, reject) => {
                let settled = false;
                const timer = setTimeout(() => {
                    if (settled) return;
                    settled = true;
                    reportContent(handler, true);
                    reject(new Error("Report submission timed out"));
                }, 8000);
                const handler = (res: any) => {
                    if (settled) return;
                    settled = true;
                    clearTimeout(timer);
                    reportContent(handler, true);
                    if (res?.success) resolve();
                    else reject(new Error(res?.msg || "Failed to submit report"));
                };
                reportContent(handler);
                reportContent({
                    targetType,
                    targetUserId,
                    targetMessageId,
                    targetConversationId,
                    category,
                    description: description.trim().slice(0, 1000),
                });
            });

            if (alsoBlock && targetUserId && targetType !== "group") {
                blockUser({ targetUserId, block: true });
            }

            hapticTap("celebration");
            onClose();
            onReported?.();
            BubblyAlert.alert(
                "Report Submitted",
                alsoBlock
                    ? "Thank you. Our safety team has received your report and this user has been blocked."
                    : "Thank you. Our safety team has received your report for review."
            );
        } catch (err: any) {
            hapticTap("error");
            BubblyAlert.alert("Report Failed", err?.message || "Could not submit your report.");
        } finally {
            setSubmitting(false);
        }
    };

    const title =
        targetType === "message"
            ? "Report Message"
            : targetType === "group"
            ? "Report Group"
            : "Report User";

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
                        <View style={styles.iconCircle}>
                            <Icons.Flag size={18} color={colors.rose} weight="fill" />
                        </View>
                        <View style={{ flex: 1 }}>
                            <Typo size={17} fontWeight="800" color={colors.neutral900}>
                                {title}
                            </Typo>
                            {!!targetLabel && (
                                <Typo size={12} color={colors.neutral500} textProps={{ numberOfLines: 1 }}>
                                    {targetLabel}
                                </Typo>
                            )}
                        </View>
                        <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
                            <Icons.X size={18} color={colors.neutral600} weight="bold" />
                        </TouchableOpacity>
                    </View>

                    <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
                        <Typo size={12.5} fontWeight="700" color={colors.neutral600} style={styles.sectionLabel}>
                            WHY ARE YOU REPORTING THIS?
                        </Typo>
                        <View style={styles.chipsWrap}>
                            {REPORT_CATEGORIES.map((item) => {
                                const selected = category === item.key;
                                return (
                                    <TouchableOpacity
                                        key={item.key}
                                        style={[styles.chip, selected && styles.chipSelected]}
                                        onPress={() => {
                                            hapticTap("light");
                                            setCategory(item.key);
                                        }}
                                        activeOpacity={0.8}
                                    >
                                        <Typo
                                            size={12.5}
                                            fontWeight={selected ? "700" : "600"}
                                            color={selected ? colors.black : colors.neutral700}
                                        >
                                            {item.label}
                                        </Typo>
                                    </TouchableOpacity>
                                );
                            })}
                        </View>

                        <Typo size={12.5} fontWeight="700" color={colors.neutral600} style={styles.sectionLabel}>
                            ADDITIONAL DETAILS (OPTIONAL)
                        </Typo>
                        <TextInput
                            style={styles.textArea}
                            placeholder="Share context that will help our safety moderators..."
                            placeholderTextColor={colors.neutral400}
                            value={description}
                            onChangeText={setDescription}
                            multiline
                            maxLength={1000}
                            textAlignVertical="top"
                        />

                        {canBlockUser && (
                            <View style={styles.blockRow}>
                                <View style={{ flex: 1, paddingRight: scale(10) }}>
                                    <Typo size={14} fontWeight="700" color={colors.neutral900}>
                                        Also block this user
                                    </Typo>
                                    <Typo size={12} color={colors.neutral500}>
                                        Stop them from calling or messaging you on Bydrop.
                                    </Typo>
                                </View>
                                <Switch
                                    value={alsoBlock}
                                    onValueChange={(val) => {
                                        hapticTap("light");
                                        setAlsoBlock(val);
                                    }}
                                    trackColor={{ false: colors.neutral200, true: colors.rose + "88" }}
                                    thumbColor={alsoBlock ? colors.rose : colors.white}
                                />
                            </View>
                        )}
                    </ScrollView>

                    <TouchableOpacity
                        style={[styles.submitBtn, submitting && { opacity: 0.65 }]}
                        onPress={handleSubmit}
                        disabled={submitting}
                        activeOpacity={0.85}
                    >
                        {submitting ? (
                            <ActivityIndicator size="small" color={colors.white} />
                        ) : (
                            <Typo size={14.5} fontWeight="800" color={colors.white}>
                                Submit Report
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
        maxHeight: "82%",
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
        marginBottom: spacingY._15,
    },
    iconCircle: {
        width: scale(36),
        height: scale(36),
        borderRadius: scale(18),
        backgroundColor: colors.rose + "18",
        alignItems: "center",
        justifyContent: "center",
    },
    closeBtn: {
        padding: scale(6),
        borderRadius: radius.full,
        backgroundColor: colors.neutral100,
    },
    sectionLabel: {
        letterSpacing: 0.5,
        marginBottom: spacingY._8,
        marginTop: spacingY._6,
    },
    chipsWrap: {
        flexDirection: "row",
        flexWrap: "wrap",
        gap: scale(8),
        marginBottom: spacingY._15,
    },
    chip: {
        paddingHorizontal: scale(12),
        paddingVertical: verticalScale(7),
        borderRadius: radius.full,
        backgroundColor: colors.neutral100,
        borderWidth: 1,
        borderColor: colors.neutral200,
    },
    chipSelected: {
        backgroundColor: colors.primary,
        borderColor: colors.primaryDark,
    },
    textArea: {
        backgroundColor: colors.neutral50,
        borderWidth: 1,
        borderColor: colors.neutral200,
        borderRadius: radius._15,
        padding: spacingX._12,
        minHeight: verticalScale(84),
        fontSize: verticalScale(13.5),
        color: colors.neutral900,
        marginBottom: spacingY._15,
    },
    blockRow: {
        flexDirection: "row",
        alignItems: "center",
        backgroundColor: colors.neutral50,
        borderRadius: radius._15,
        padding: spacingX._12,
        borderWidth: 1,
        borderColor: colors.neutral200,
        marginBottom: spacingY._15,
    },
    submitBtn: {
        backgroundColor: colors.rose,
        borderRadius: radius.full,
        paddingVertical: verticalScale(13),
        alignItems: "center",
        marginTop: spacingY._8,
    },
});
