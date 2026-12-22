/**
 * frontend/components/StoryPrivacyModal.tsx
 *
 * Reusable modal to select contacts excluded from seeing the user's Stories.
 * Syncs with User.privacy.storyHiddenFrom via `updatePrivacy` + `persistPreferencesPatch`.
 */

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
    ActivityIndicator,
    Modal,
    ScrollView,
    StyleSheet,
    TextInput,
    TouchableOpacity,
    View,
} from "react-native";
import * as Icons from "phosphor-react-native";
import { colors, radius, spacingX, spacingY } from "../constants/theme";
import { scale, verticalScale } from "../utils/styling";
import { hapticTap } from "../utils/haptics";
import Typo from "./Typo";
import Avatar from "./Avatar";
import { getContacts } from "../socket/socketEvents";

interface StoryPrivacyModalProps {
    visible: boolean;
    selectedIds: string[];
    currentUserId?: string | null;
    onSave: (nextHiddenIds: string[]) => Promise<void> | void;
    onClose: () => void;
}

export const StoryPrivacyModal: React.FC<StoryPrivacyModalProps> = ({
    visible,
    selectedIds,
    currentUserId,
    onSave,
    onClose,
}) => {
    const [contacts, setContacts] = useState<any[]>([]);
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [search, setSearch] = useState("");
    const [draftIds, setDraftIds] = useState<string[]>(selectedIds);
    const wasVisibleRef = useRef(visible);

    useEffect(() => {
        if (!visible) {
            wasVisibleRef.current = false;
            return;
        }
        if (!wasVisibleRef.current) {
            setDraftIds(selectedIds || []);
            setSearch("");
        }
        wasVisibleRef.current = visible;
        setLoading(true);
        const timer = setTimeout(() => setLoading(false), 5000);
        const handler = (res: any) => {
            clearTimeout(timer);
            setLoading(false);
            getContacts(handler, true);
            if (res?.success && Array.isArray(res.data)) {
                setContacts(res.data);
            }
        };
        getContacts(handler);
        getContacts(null);
        return () => {
            clearTimeout(timer);
            getContacts(handler, true);
        };
    }, [visible, selectedIds]);

    const filteredContacts = useMemo(() => {
        const q = search.trim().toLowerCase();
        return contacts.filter((c) => {
            const cid = String(c?._id || c?.id || "");
            if (!cid || (currentUserId && cid === String(currentUserId))) return false;
            if (!q) return true;
            return (
                String(c.name || "").toLowerCase().includes(q) ||
                String(c.email || "").toLowerCase().includes(q)
            );
        });
    }, [contacts, currentUserId, search]);

    const toggleId = (cid: string) => {
        hapticTap("light");
        setDraftIds((prev) =>
            prev.includes(cid) ? prev.filter((id) => id !== cid) : [...prev, cid]
        );
    };

    const handleConfirm = async () => {
        if (saving) return;
        setSaving(true);
        hapticTap("medium");
        try {
            await onSave(draftIds);
            onClose();
        } finally {
            setSaving(false);
        }
    };

    return (
        <Modal
            visible={visible}
            transparent
            animationType="slide"
            onRequestClose={() => !saving && onClose()}
        >
            <View style={styles.backdrop}>
                <View style={styles.sheet}>
                    <View style={styles.header}>
                        <View style={styles.headerBadge}>
                            <Icons.EyeSlash size={18} color={colors.primaryDark} weight="fill" />
                        </View>
                        <View style={{ flex: 1 }}>
                            <Typo size={16} fontWeight="800" color={colors.neutral900}>
                                Hide Story From...
                            </Typo>
                            <Typo size={11.5} color={colors.neutral500}>
                                {draftIds.length === 0
                                    ? "Visible to all contacts"
                                    : `${draftIds.length} contact${draftIds.length === 1 ? "" : "s"} excluded`}
                            </Typo>
                        </View>
                        <TouchableOpacity onPress={onClose} style={styles.closeBtn} disabled={saving}>
                            <Icons.X size={18} color={colors.neutral600} weight="bold" />
                        </TouchableOpacity>
                    </View>

                    <View style={styles.searchBar}>
                        <Icons.MagnifyingGlass size={16} color={colors.neutral400} weight="bold" />
                        <TextInput
                            style={styles.searchInput}
                            placeholder="Search contacts..."
                            placeholderTextColor={colors.neutral400}
                            value={search}
                            onChangeText={setSearch}
                        />
                        {draftIds.length > 0 && (
                            <TouchableOpacity onPress={() => { hapticTap("light"); setDraftIds([]); }}>
                                <Typo size={11.5} fontWeight="700" color={colors.rose}>Clear</Typo>
                            </TouchableOpacity>
                        )}
                    </View>

                    {loading && contacts.length === 0 ? (
                        <View style={styles.centerBox}>
                            <ActivityIndicator size="small" color={colors.primary} />
                        </View>
                    ) : filteredContacts.length === 0 ? (
                        <View style={styles.centerBox}>
                            <Typo size={13} color={colors.neutral400}>No contacts found.</Typo>
                        </View>
                    ) : (
                        <ScrollView showsVerticalScrollIndicator={false} style={{ flex: 1 }}>
                            {filteredContacts.map((c) => {
                                const cid = String(c._id || c.id);
                                const excluded = draftIds.includes(cid);
                                return (
                                    <TouchableOpacity
                                        key={cid}
                                        style={[styles.row, excluded && styles.rowExcluded]}
                                        onPress={() => toggleId(cid)}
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
                                        <View style={[styles.checkCircle, excluded && styles.checkCircleActive]}>
                                            {excluded && <Icons.EyeSlash size={12} color={colors.white} weight="bold" />}
                                        </View>
                                    </TouchableOpacity>
                                );
                            })}
                        </ScrollView>
                    )}

                    <TouchableOpacity
                        style={styles.saveBtn}
                        onPress={handleConfirm}
                        disabled={saving}
                        activeOpacity={0.85}
                    >
                        {saving ? (
                            <ActivityIndicator size="small" color={colors.black} />
                        ) : (
                            <Typo size={14} fontWeight="800" color={colors.black}>
                                Save Story Privacy ({draftIds.length} Hidden)
                            </Typo>
                        )}
                    </TouchableOpacity>
                </View>
            </View>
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
        height: "78%",
        paddingHorizontal: spacingX._20,
        paddingTop: spacingY._15,
        paddingBottom: spacingY._20,
        gap: spacingY._10,
    },
    header: {
        flexDirection: "row",
        alignItems: "center",
        gap: scale(10),
        paddingBottom: spacingY._10,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: colors.neutral200,
    },
    headerBadge: {
        width: scale(36),
        height: scale(36),
        borderRadius: radius.full,
        backgroundColor: colors.primaryLight,
        alignItems: "center",
        justifyContent: "center",
    },
    closeBtn: {
        width: scale(34),
        height: scale(34),
        borderRadius: radius.full,
        backgroundColor: colors.neutral100,
        alignItems: "center",
        justifyContent: "center",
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
    centerBox: {
        flex: 1,
        alignItems: "center",
        justifyContent: "center",
    },
    row: {
        flexDirection: "row",
        alignItems: "center",
        gap: scale(10),
        paddingVertical: verticalScale(8),
        paddingHorizontal: scale(8),
        borderRadius: radius._12,
    },
    rowExcluded: {
        backgroundColor: "#fff1f2",
    },
    checkCircle: {
        width: scale(24),
        height: scale(24),
        borderRadius: radius.full,
        borderWidth: 1.5,
        borderColor: colors.neutral300,
        alignItems: "center",
        justifyContent: "center",
    },
    checkCircleActive: {
        backgroundColor: colors.rose,
        borderColor: colors.rose,
    },
    saveBtn: {
        backgroundColor: colors.primary,
        borderRadius: radius.full,
        paddingVertical: verticalScale(13),
        alignItems: "center",
        justifyContent: "center",
    },
});
