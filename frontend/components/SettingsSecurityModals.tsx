import React, { useCallback, useEffect, useRef, useState } from "react";
import {
    ActivityIndicator,
    FlatList,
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
import * as Icons from "phosphor-react-native";
import moment from "moment";
import { colors, radius, spacingX, spacingY } from "../constants/theme";
import { scale, verticalScale } from "../utils/styling";
import { hapticTap } from "../utils/haptics";
import { API_URL } from "../constants";
import { getAuthToken } from "../utils/secureStore";
import {
    backupMyKeyToServer,
    restoreMyKeyFromServer,
} from "../utils/e2ee";
import { useAuth } from "../contexts/authContext";
import {
    isSocketConnected,
    moderatorListReports,
    moderatorUpdateReport,
} from "../socket/socketEvents";
import Typo from "./Typo";
import { BubblyAlert } from "./BubblyAlert";

// ─── Change Password Modal ───────────────────────────────────────────────────

export const ChangePasswordModal = ({
    visible,
    onClose,
    onTokenUpdated,
    onRequireRelogin,
}: {
    visible: boolean;
    onClose: () => void;
    onTokenUpdated?: (nextToken: string) => Promise<void>;
    onRequireRelogin?: () => Promise<void>;
}) => {
    const insets = useSafeAreaInsets();
    const [currentPassword, setCurrentPassword] = useState("");
    const [newPassword, setNewPassword] = useState("");
    const [confirmPassword, setConfirmPassword] = useState("");
    const [showPasswords, setShowPasswords] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [errorText, setErrorText] = useState("");
    const wasVisibleRef = useRef(visible);

    useEffect(() => {
        if (visible && !wasVisibleRef.current) {
            setCurrentPassword("");
            setNewPassword("");
            setConfirmPassword("");
            setShowPasswords(false);
            setErrorText("");
            setSubmitting(false);
        }
        wasVisibleRef.current = visible;
    }, [visible]);

    const handleSubmit = async () => {
        if (submitting) return;
        setErrorText("");

        if (!currentPassword) {
            setErrorText("Enter your current password.");
            return;
        }
        if (newPassword.length < 8 || newPassword.length > 128) {
            setErrorText("New password must be 8–128 characters.");
            return;
        }
        if (newPassword !== confirmPassword) {
            setErrorText("New passwords do not match.");
            return;
        }
        if (newPassword === currentPassword) {
            setErrorText("Choose a new password different from your current password.");
            return;
        }

        const jwt = await getAuthToken();
        if (!jwt) {
            setErrorText("Session expired. Please sign in again.");
            return;
        }

        setSubmitting(true);
        hapticTap("heavy");
        try {
            const res = await fetch(`${API_URL}/auth/change-password`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${jwt}`,
                },
                body: JSON.stringify({ currentPassword, newPassword }),
            });
            const json = await res.json().catch(() => null);
            if (!res.ok || !json?.success) {
                hapticTap("error");
                setErrorText(json?.msg || "Failed to update password.");
                return;
            }

            if (json.token && onTokenUpdated) {
                await onTokenUpdated(json.token);
            } else if (onRequireRelogin) {
                await onRequireRelogin();
            }

            hapticTap("celebration");
            onClose();
            BubblyAlert.alert(
                "Password Updated",
                "Your password was changed and previous sessions on other devices were signed out."
            );
        } catch {
            hapticTap("error");
            setErrorText("Network error. Check your connection and try again.");
        } finally {
            setSubmitting(false);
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
                        <View style={[styles.iconCircle, { backgroundColor: "#16a34a1F" }]}>
                            <Icons.LockKey size={18} color="#16a34a" weight="fill" />
                        </View>
                        <View style={{ flex: 1 }}>
                            <Typo size={17} fontWeight="800" color={colors.neutral900}>
                                Change Password
                            </Typo>
                            <Typo size={12} color={colors.neutral500}>
                                Updates your password and revokes older sessions
                            </Typo>
                        </View>
                        <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
                            <Icons.X size={18} color={colors.neutral600} weight="bold" />
                        </TouchableOpacity>
                    </View>

                    <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
                        <Typo size={12} fontWeight="700" color={colors.neutral600} style={styles.label}>
                            CURRENT PASSWORD
                        </Typo>
                        <TextInput
                            style={styles.input}
                            placeholder="Enter current password"
                            placeholderTextColor={colors.neutral400}
                            secureTextEntry={!showPasswords}
                            value={currentPassword}
                            onChangeText={setCurrentPassword}
                            autoCapitalize="none"
                        />

                        <Typo size={12} fontWeight="700" color={colors.neutral600} style={styles.label}>
                            NEW PASSWORD (MIN 8 CHARACTERS)
                        </Typo>
                        <TextInput
                            style={styles.input}
                            placeholder="Enter strong new password"
                            placeholderTextColor={colors.neutral400}
                            secureTextEntry={!showPasswords}
                            value={newPassword}
                            onChangeText={setNewPassword}
                            autoCapitalize="none"
                        />

                        <Typo size={12} fontWeight="700" color={colors.neutral600} style={styles.label}>
                            CONFIRM NEW PASSWORD
                        </Typo>
                        <TextInput
                            style={styles.input}
                            placeholder="Re-enter new password"
                            placeholderTextColor={colors.neutral400}
                            secureTextEntry={!showPasswords}
                            value={confirmPassword}
                            onChangeText={setConfirmPassword}
                            autoCapitalize="none"
                        />

                        <TouchableOpacity
                            style={styles.showPassRow}
                            onPress={() => setShowPasswords((v) => !v)}
                            activeOpacity={0.75}
                        >
                            {showPasswords ? (
                                <Icons.EyeSlash size={16} color={colors.neutral600} />
                            ) : (
                                <Icons.Eye size={16} color={colors.neutral600} />
                            )}
                            <Typo size={12.5} fontWeight="600" color={colors.neutral600}>
                                {showPasswords ? "Hide passwords" : "Show passwords"}
                            </Typo>
                        </TouchableOpacity>

                        {!!errorText && (
                            <Typo size={12.5} fontWeight="600" color={colors.rose} style={{ marginBottom: spacingY._10 }}>
                                {errorText}
                            </Typo>
                        )}
                    </ScrollView>

                    <TouchableOpacity
                        style={[styles.primaryBtn, submitting && { opacity: 0.65 }]}
                        onPress={handleSubmit}
                        disabled={submitting}
                        activeOpacity={0.85}
                    >
                        {submitting ? (
                            <ActivityIndicator size="small" color={colors.black} />
                        ) : (
                            <Typo size={14.5} fontWeight="800" color={colors.black}>
                                Update Password
                            </Typo>
                        )}
                    </TouchableOpacity>
                </View>
            </KeyboardAvoidingView>
        </Modal>
    );
};

// ─── Encrypted Key Backup Setup Modal ────────────────────────────────────────

function computePassphraseStrength(pass: string): { label: string; color: string; pct: number } {
    if (!pass) return { label: "Enter passphrase", color: colors.neutral400, pct: 0 };
    let score = 0;
    if (pass.length >= 8) score++;
    if (pass.length >= 12) score++;
    if (/[A-Z]/.test(pass) && /[a-z]/.test(pass)) score++;
    if (/\d/.test(pass)) score++;
    if (/[^A-Za-z0-9]/.test(pass)) score++;
    if (score <= 1) return { label: "Weak", color: colors.rose, pct: 25 };
    if (score === 2) return { label: "Fair", color: "#f59e0b", pct: 55 };
    if (score === 3 || score === 4) return { label: "Strong", color: "#16a34a", pct: 80 };
    return { label: "Very Strong", color: "#15803d", pct: 100 };
}

export const EncryptedBackupModal = ({
    visible,
    userId,
    isBackedUp,
    onClose,
    onBackupComplete,
}: {
    visible: boolean;
    userId?: string;
    isBackedUp: boolean;
    onClose: () => void;
    onBackupComplete: () => void;
}) => {
    const insets = useSafeAreaInsets();
    const [passphrase, setPassphrase] = useState("");
    const [confirm, setConfirm] = useState("");
    const [showText, setShowText] = useState(false);
    const [saving, setSaving] = useState(false);
    const [errorText, setErrorText] = useState("");
    const wasVisibleRef = useRef(visible);

    useEffect(() => {
        if (visible && !wasVisibleRef.current) {
            setPassphrase("");
            setConfirm("");
            setShowText(false);
            setErrorText("");
            setSaving(false);
        }
        wasVisibleRef.current = visible;
    }, [visible]);

    const strength = computePassphraseStrength(passphrase);

    const handleSaveBackup = async () => {
        if (saving || !userId) return;
        setErrorText("");
        if (passphrase.length < 8) {
            setErrorText("Recovery passphrase must be at least 8 characters.");
            return;
        }
        if (passphrase !== confirm) {
            setErrorText("Passphrases do not match.");
            return;
        }
        setSaving(true);
        hapticTap("heavy");
        try {
            const ok = await backupMyKeyToServer(userId, passphrase);
            if (!ok) {
                throw new Error("Server could not save encrypted key backup.");
            }
            hapticTap("celebration");
            onBackupComplete();
            onClose();
            BubblyAlert.alert(
                "Encrypted Backup Saved",
                "Your E2EE identity key is backed up securely with your passphrase."
            );
        } catch (err: any) {
            hapticTap("error");
            setErrorText(err?.message || "Failed to save encrypted backup.");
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
                        <View style={[styles.iconCircle, { backgroundColor: colors.primaryLight }]}>
                            <Icons.Key size={18} color={colors.primaryDark} weight="fill" />
                        </View>
                        <View style={{ flex: 1 }}>
                            <Typo size={17} fontWeight="800" color={colors.neutral900}>
                                Encrypted Chat Backup
                            </Typo>
                            <Typo size={12} color={isBackedUp ? "#16a34a" : colors.neutral500} fontWeight="600">
                                {isBackedUp ? "Status: Backed Up" : "Status: Not Backed Up"}
                            </Typo>
                        </View>
                        <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
                            <Icons.X size={18} color={colors.neutral600} weight="bold" />
                        </TouchableOpacity>
                    </View>

                    <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
                        <View style={styles.warningBox}>
                            <Icons.ShieldCheck size={16} color={colors.primaryDark} weight="fill" />
                            <Typo size={12} color={colors.neutral700} style={{ flex: 1, lineHeight: 17 }}>
                                Your recovery passphrase encrypts your E2EE private key on this device. Bydrop never sees your passphrase and cannot recover it if forgotten.
                            </Typo>
                        </View>

                        <Typo size={12} fontWeight="700" color={colors.neutral600} style={styles.label}>
                            {isBackedUp ? "NEW RECOVERY PASSPHRASE (MIN 8 CHARS)" : "RECOVERY PASSPHRASE (MIN 8 CHARS)"}
                        </Typo>
                        <TextInput
                            style={styles.input}
                            placeholder="Enter memorable strong passphrase"
                            placeholderTextColor={colors.neutral400}
                            secureTextEntry={!showText}
                            value={passphrase}
                            onChangeText={setPassphrase}
                            autoCapitalize="none"
                        />

                        {!!passphrase && (
                            <View style={{ marginBottom: spacingY._12 }}>
                                <View style={styles.strengthTrack}>
                                    <View
                                        style={[
                                            styles.strengthFill,
                                            { width: `${strength.pct}%`, backgroundColor: strength.color },
                                        ]}
                                    />
                                </View>
                                <Typo size={11.5} fontWeight="700" color={strength.color} style={{ marginTop: 4 }}>
                                    Strength: {strength.label}
                                </Typo>
                            </View>
                        )}

                        <Typo size={12} fontWeight="700" color={colors.neutral600} style={styles.label}>
                            CONFIRM PASSPHRASE
                        </Typo>
                        <TextInput
                            style={styles.input}
                            placeholder="Re-enter passphrase"
                            placeholderTextColor={colors.neutral400}
                            secureTextEntry={!showText}
                            value={confirm}
                            onChangeText={setConfirm}
                            autoCapitalize="none"
                        />

                        <TouchableOpacity
                            style={styles.showPassRow}
                            onPress={() => setShowText((v) => !v)}
                            activeOpacity={0.75}
                        >
                            {showText ? (
                                <Icons.EyeSlash size={16} color={colors.neutral600} />
                            ) : (
                                <Icons.Eye size={16} color={colors.neutral600} />
                            )}
                            <Typo size={12.5} fontWeight="600" color={colors.neutral600}>
                                {showText ? "Hide passphrase" : "Show passphrase"}
                            </Typo>
                        </TouchableOpacity>

                        {!!errorText && (
                            <Typo size={12.5} fontWeight="600" color={colors.rose} style={{ marginBottom: spacingY._10 }}>
                                {errorText}
                            </Typo>
                        )}
                    </ScrollView>

                    <TouchableOpacity
                        style={[styles.primaryBtn, saving && { opacity: 0.65 }]}
                        onPress={handleSaveBackup}
                        disabled={saving}
                        activeOpacity={0.85}
                    >
                        {saving ? (
                            <ActivityIndicator size="small" color={colors.black} />
                        ) : (
                            <Typo size={14.5} fontWeight="800" color={colors.black}>
                                {isBackedUp ? "Update Encrypted Backup" : "Enable Encrypted Backup"}
                            </Typo>
                        )}
                    </TouchableOpacity>
                </View>
            </KeyboardAvoidingView>
        </Modal>
    );
};

// ─── New-Device Restore Encrypted Backup Modal ───────────────────────────────

export const RestoreBackupModal = () => {
    const {
        user,
        token,
        needsKeyBackupRestore,
        markKeyBackupRestored,
        dismissKeyBackupRestore,
    } = useAuth();
    const insets = useSafeAreaInsets();
    const [passphrase, setPassphrase] = useState("");
    const [showText, setShowText] = useState(false);
    const [restoring, setRestoring] = useState(false);
    const [errorText, setErrorText] = useState("");

    const visible = Boolean(needsKeyBackupRestore && user?.id && token);
    const isFirstRenderRef = useRef(true);

    useEffect(() => {
        if (isFirstRenderRef.current) {
            isFirstRenderRef.current = false;
            return;
        }
        if (visible) {
            setPassphrase("");
            setShowText(false);
            setErrorText("");
            setRestoring(false);
        }
    }, [visible]);

    if (!visible) return null;

    const handleRestore = async () => {
        if (restoring || !user?.id) return;
        setErrorText("");
        if (!passphrase) {
            setErrorText("Enter your encrypted backup passphrase.");
            return;
        }
        setRestoring(true);
        hapticTap("heavy");
        try {
            const ok = await restoreMyKeyFromServer(user.id, passphrase, token);
            if (!ok) {
                hapticTap("error");
                setErrorText("Incorrect recovery passphrase. Please check and try again.");
                return;
            }
            hapticTap("celebration");
            markKeyBackupRestored?.();
            BubblyAlert.alert(
                "Encrypted Chats Restored",
                "Your E2EE identity key was restored on this device."
            );
        } catch {
            hapticTap("error");
            setErrorText("Could not restore backup right now. Check your network connection.");
        } finally {
            setRestoring(false);
        }
    };

    const handleStartFresh = () => {
        hapticTap("warning");
        BubblyAlert.alert(
            "Start Fresh Without Backup?",
            "WARNING: Generating new keys means you will NOT be able to decrypt older encrypted messages on this account.",
            [
                { text: "Cancel", style: "cancel" },
                {
                    text: "Start Fresh",
                    style: "destructive",
                    onPress: () => {
                        dismissKeyBackupRestore?.(true);
                    },
                },
            ]
        );
    };

    return (
        <Modal visible={visible} transparent animationType="fade" onRequestClose={() => {}}>
            <KeyboardAvoidingView
                style={[styles.overlay, { justifyContent: "center", paddingHorizontal: spacingX._20 }]}
                behavior={Platform.OS === "ios" ? "padding" : undefined}
            >
                <View style={[styles.restoreCard, { paddingBottom: Math.max(insets.bottom, spacingY._15) }]}>
                    <View style={styles.header}>
                        <View style={[styles.iconCircle, { backgroundColor: colors.primaryLight }]}>
                            <Icons.CloudArrowDown size={20} color={colors.primaryDark} weight="fill" />
                        </View>
                        <View style={{ flex: 1 }}>
                            <Typo size={17} fontWeight="800" color={colors.neutral900}>
                                Restore Encrypted Chats
                            </Typo>
                            <Typo size={12} color={colors.neutral500}>
                                Enter your backup passphrase for this new device
                            </Typo>
                        </View>
                    </View>

                    <Typo size={12} fontWeight="700" color={colors.neutral600} style={styles.label}>
                        RECOVERY PASSPHRASE
                    </Typo>
                    <TextInput
                        style={styles.input}
                        placeholder="Enter your recovery passphrase"
                        placeholderTextColor={colors.neutral400}
                        secureTextEntry={!showText}
                        value={passphrase}
                        onChangeText={setPassphrase}
                        autoCapitalize="none"
                    />

                    <TouchableOpacity
                        style={styles.showPassRow}
                        onPress={() => setShowText((v) => !v)}
                        activeOpacity={0.75}
                    >
                        {showText ? (
                            <Icons.EyeSlash size={16} color={colors.neutral600} />
                        ) : (
                            <Icons.Eye size={16} color={colors.neutral600} />
                        )}
                        <Typo size={12.5} fontWeight="600" color={colors.neutral600}>
                            {showText ? "Hide passphrase" : "Show passphrase"}
                        </Typo>
                    </TouchableOpacity>

                    {!!errorText && (
                        <Typo size={12.5} fontWeight="600" color={colors.rose} style={{ marginBottom: spacingY._10 }}>
                            {errorText}
                        </Typo>
                    )}

                    <TouchableOpacity
                        style={[styles.primaryBtn, restoring && { opacity: 0.65 }]}
                        onPress={handleRestore}
                        disabled={restoring}
                        activeOpacity={0.85}
                    >
                        {restoring ? (
                            <ActivityIndicator size="small" color={colors.black} />
                        ) : (
                            <Typo size={14.5} fontWeight="800" color={colors.black}>
                                Restore My Keys
                            </Typo>
                        )}
                    </TouchableOpacity>

                    <TouchableOpacity
                        style={styles.startFreshBtn}
                        onPress={handleStartFresh}
                        disabled={restoring}
                        activeOpacity={0.75}
                    >
                        <Typo size={12.5} fontWeight="700" color={colors.rose}>
                            Start Fresh (Cannot read older chats)
                        </Typo>
                    </TouchableOpacity>
                </View>
            </KeyboardAvoidingView>
        </Modal>
    );
};

// ─── Moderator Queue Modal ───────────────────────────────────────────────────

export const ModeratorQueueModal = ({
    visible,
    onClose,
}: {
    visible: boolean;
    onClose: () => void;
}) => {
    const insets = useSafeAreaInsets();
    const [tab, setTab] = useState<"ugc" | "errors">("ugc");
    const [ugcReports, setUgcReports] = useState<any[]>([]);
    const [errorReports, setErrorReports] = useState<any[]>([]);
    const [loading, setLoading] = useState(false);
    const [busyId, setBusyId] = useState<string | null>(null);

    const loadReports = useCallback(async () => {
        setLoading(true);
        try {
            if (isSocketConnected()) {
                await new Promise<void>((resolve) => {
                    const timer = setTimeout(() => {
                        moderatorListReports(handler, true);
                        resolve();
                    }, 5000);
                    const handler = (res: any) => {
                        clearTimeout(timer);
                        moderatorListReports(handler, true);
                        if (res?.success && Array.isArray(res.data)) {
                            setUgcReports(res.data);
                        }
                        resolve();
                    };
                    moderatorListReports(handler);
                    moderatorListReports(null);
                });
            }

            const jwt = await getAuthToken();
            if (jwt) {
                const res = await fetch(`${API_URL}/api/admin/reports?limit=50`, {
                    headers: { Authorization: `Bearer ${jwt}` },
                });
                const json = await res.json().catch(() => null);
                if (res.ok && json?.success && Array.isArray(json.data)) {
                    setErrorReports(json.data);
                }
            }
        } catch {
            // ignore load failures gracefully
        } finally {
            setLoading(false);
        }
    }, []);

    const hasLoadedRef = useRef(false);
    useEffect(() => {
        if (visible && !hasLoadedRef.current) {
            hasLoadedRef.current = true;
            loadReports();
        }
    }, [visible, loadReports]);

    const handleUgcStatus = async (reportId: string, status: "reviewed" | "actioned" | "dismissed") => {
        if (busyId) return;
        setBusyId(reportId);
        hapticTap("medium");
        try {
            await new Promise<void>((resolve, reject) => {
                const timer = setTimeout(() => {
                    moderatorUpdateReport(handler, true);
                    reject(new Error("Timed out"));
                }, 6000);
                const handler = (res: any) => {
                    clearTimeout(timer);
                    moderatorUpdateReport(handler, true);
                    if (res?.success) {
                        setUgcReports((prev) =>
                            prev.map((r) => (r._id === reportId ? { ...r, status } : r))
                        );
                        resolve();
                    } else {
                        reject(new Error(res?.msg || "Failed to update report"));
                    }
                };
                moderatorUpdateReport(handler);
                moderatorUpdateReport({ reportId, status });
            });
            hapticTap("success");
        } catch (err: any) {
            hapticTap("error");
            BubblyAlert.alert("Moderation", err?.message || "Could not update report.");
        } finally {
            setBusyId(null);
        }
    };

    const handleErrorStatus = async (reportId: string, status: "investigating" | "resolved" | "dismissed") => {
        if (busyId) return;
        setBusyId(reportId);
        hapticTap("medium");
        try {
            const jwt = await getAuthToken();
            const res = await fetch(`${API_URL}/api/admin/reports/${reportId}/status`, {
                method: "PATCH",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${jwt}`,
                },
                body: JSON.stringify({ status }),
            });
            const json = await res.json().catch(() => null);
            if (!res.ok || !json?.success) {
                throw new Error(json?.msg || "Failed to update error report");
            }
            setErrorReports((prev) => prev.map((r) => (r._id === reportId ? { ...r, status } : r)));
            hapticTap("success");
        } catch (err: any) {
            hapticTap("error");
            BubblyAlert.alert("Moderation", err?.message || "Could not update status.");
        } finally {
            setBusyId(null);
        }
    };

    const activeData = tab === "ugc" ? ugcReports : errorReports;

    return (
        <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
            <View style={styles.overlay}>
                <View style={[styles.sheet, { maxHeight: "88%", paddingBottom: Math.max(insets.bottom, spacingY._20) }]}>
                    <View style={styles.handle} />
                    <View style={styles.header}>
                        <View style={[styles.iconCircle, { backgroundColor: colors.primaryLight }]}>
                            <Icons.ShieldWarning size={18} color={colors.primaryDark} weight="fill" />
                        </View>
                        <View style={{ flex: 1 }}>
                            <Typo size={17} fontWeight="800" color={colors.neutral900}>
                                Moderation Queue
                            </Typo>
                            <Typo size={12} color={colors.neutral500}>
                                Review & resolve user safety and crash reports
                            </Typo>
                        </View>
                        <TouchableOpacity onPress={loadReports} style={[styles.closeBtn, { marginRight: 6 }]}>
                            <Icons.ArrowClockwise size={17} color={colors.neutral700} weight="bold" />
                        </TouchableOpacity>
                        <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
                            <Icons.X size={18} color={colors.neutral600} weight="bold" />
                        </TouchableOpacity>
                    </View>

                    <View style={styles.modTabs}>
                        <TouchableOpacity
                            style={[styles.modTabBtn, tab === "ugc" && styles.modTabActive]}
                            onPress={() => setTab("ugc")}
                        >
                            <Typo size={12.5} fontWeight="700" color={tab === "ugc" ? colors.black : colors.neutral600}>
                                Safety Reports ({ugcReports.length})
                            </Typo>
                        </TouchableOpacity>
                        <TouchableOpacity
                            style={[styles.modTabBtn, tab === "errors" && styles.modTabActive]}
                            onPress={() => setTab("errors")}
                        >
                            <Typo size={12.5} fontWeight="700" color={tab === "errors" ? colors.black : colors.neutral600}>
                                Bug Reports ({errorReports.length})
                            </Typo>
                        </TouchableOpacity>
                    </View>

                    {loading ? (
                        <View style={{ paddingVertical: verticalScale(40), alignItems: "center" }}>
                            <ActivityIndicator size="large" color={colors.primaryDark} />
                        </View>
                    ) : (
                        <FlatList
                            data={activeData}
                            keyExtractor={(item, idx) => String(item._id || idx)}
                            showsVerticalScrollIndicator={false}
                            ListEmptyComponent={
                                <View style={{ paddingVertical: verticalScale(36), alignItems: "center" }}>
                                    <Icons.CheckCircle size={32} color={colors.green} weight="duotone" />
                                    <Typo size={14} fontWeight="700" color={colors.neutral700} style={{ marginTop: 8 }}>
                                        Queue is clear
                                    </Typo>
                                </View>
                            }
                            renderItem={({ item }) => (
                                <View style={styles.reportCard}>
                                    <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                                        <Typo size={12} fontWeight="800" color={colors.primaryDark}>
                                            {tab === "ugc"
                                                ? `${String(item.targetType || "").toUpperCase()} · ${String(item.category || "").toUpperCase()}`
                                                : `${String(item.type || "").toUpperCase()} · ${String(item.category || "").toUpperCase()}`}
                                        </Typo>
                                        <View style={styles.statusPill}>
                                            <Typo size={10.5} fontWeight="700" color={colors.neutral700}>
                                                {String(item.status || "open").toUpperCase()}
                                            </Typo>
                                        </View>
                                    </View>

                                    <Typo size={13.5} fontWeight="700" color={colors.neutral900} style={{ marginTop: 4 }}>
                                        {tab === "ugc"
                                            ? `Reporter: ${item.reporterId?.name || "User"}`
                                            : item.title || "Error Report"}
                                    </Typo>

                                    {!!item.description && (
                                        <Typo size={12.5} color={colors.neutral600} style={{ marginTop: 4 }}>
                                            {item.description}
                                        </Typo>
                                    )}

                                    <Typo size={11} color={colors.neutral400} style={{ marginTop: 4 }}>
                                        {moment(item.createdAt).fromNow()}
                                    </Typo>

                                    <View style={styles.modActionsRow}>
                                        {tab === "ugc" ? (
                                            <>
                                                <TouchableOpacity
                                                    style={styles.modActionBtn}
                                                    disabled={busyId === item._id}
                                                    onPress={() => handleUgcStatus(item._id, "reviewed")}
                                                >
                                                    <Typo size={11.5} fontWeight="700" color={colors.neutral800}>Review</Typo>
                                                </TouchableOpacity>
                                                <TouchableOpacity
                                                    style={[styles.modActionBtn, { backgroundColor: "#dcfce7" }]}
                                                    disabled={busyId === item._id}
                                                    onPress={() => handleUgcStatus(item._id, "actioned")}
                                                >
                                                    <Typo size={11.5} fontWeight="700" color="#15803d">Action</Typo>
                                                </TouchableOpacity>
                                                <TouchableOpacity
                                                    style={[styles.modActionBtn, { backgroundColor: colors.neutral100 }]}
                                                    disabled={busyId === item._id}
                                                    onPress={() => handleUgcStatus(item._id, "dismissed")}
                                                >
                                                    <Typo size={11.5} fontWeight="700" color={colors.neutral500}>Dismiss</Typo>
                                                </TouchableOpacity>
                                            </>
                                        ) : (
                                            <>
                                                <TouchableOpacity
                                                    style={styles.modActionBtn}
                                                    disabled={busyId === item._id}
                                                    onPress={() => handleErrorStatus(item._id, "investigating")}
                                                >
                                                    <Typo size={11.5} fontWeight="700" color={colors.neutral800}>Investigate</Typo>
                                                </TouchableOpacity>
                                                <TouchableOpacity
                                                    style={[styles.modActionBtn, { backgroundColor: "#dcfce7" }]}
                                                    disabled={busyId === item._id}
                                                    onPress={() => handleErrorStatus(item._id, "resolved")}
                                                >
                                                    <Typo size={11.5} fontWeight="700" color="#15803d">Resolve</Typo>
                                                </TouchableOpacity>
                                                <TouchableOpacity
                                                    style={[styles.modActionBtn, { backgroundColor: colors.neutral100 }]}
                                                    disabled={busyId === item._id}
                                                    onPress={() => handleErrorStatus(item._id, "dismissed")}
                                                >
                                                    <Typo size={11.5} fontWeight="700" color={colors.neutral500}>Dismiss</Typo>
                                                </TouchableOpacity>
                                            </>
                                        )}
                                    </View>
                                </View>
                            )}
                        />
                    )}
                </View>
            </View>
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
        alignItems: "center",
        justifyContent: "center",
    },
    closeBtn: {
        padding: scale(6),
        borderRadius: radius.full,
        backgroundColor: colors.neutral100,
    },
    label: {
        letterSpacing: 0.4,
        marginBottom: spacingY._6,
    },
    input: {
        backgroundColor: colors.neutral50,
        borderWidth: 1,
        borderColor: colors.neutral200,
        borderRadius: radius._12,
        paddingHorizontal: spacingX._12,
        paddingVertical: verticalScale(10),
        fontSize: verticalScale(14),
        color: colors.neutral900,
        marginBottom: spacingY._12,
    },
    showPassRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: scale(8),
        marginBottom: spacingY._12,
    },
    primaryBtn: {
        backgroundColor: colors.primary,
        borderRadius: radius.full,
        paddingVertical: verticalScale(13),
        alignItems: "center",
        marginTop: spacingY._6,
    },
    modTabs: {
        flexDirection: "row",
        backgroundColor: colors.neutral100,
        borderRadius: radius._12,
        padding: 3,
        marginBottom: spacingY._12,
    },
    modTabBtn: {
        flex: 1,
        alignItems: "center",
        paddingVertical: verticalScale(8),
        borderRadius: radius._10,
    },
    modTabActive: {
        backgroundColor: colors.white,
    },
    reportCard: {
        backgroundColor: colors.neutral50,
        borderRadius: radius._15,
        padding: spacingX._12,
        borderWidth: 1,
        borderColor: colors.neutral200,
        marginBottom: spacingY._10,
    },
    statusPill: {
        backgroundColor: colors.neutral200,
        paddingHorizontal: scale(8),
        paddingVertical: 2,
        borderRadius: radius.full,
    },
    modActionsRow: {
        flexDirection: "row",
        gap: scale(8),
        marginTop: spacingY._10,
    },
    modActionBtn: {
        backgroundColor: colors.primaryLight,
        paddingHorizontal: scale(12),
        paddingVertical: verticalScale(6),
        borderRadius: radius.full,
    },
    warningBox: {
        flexDirection: "row",
        alignItems: "flex-start",
        gap: scale(8),
        backgroundColor: colors.primaryLight + "66",
        borderRadius: radius._12,
        padding: spacingX._12,
        marginBottom: spacingY._15,
    },
    strengthTrack: {
        height: 6,
        borderRadius: 3,
        backgroundColor: colors.neutral200,
        overflow: "hidden",
    },
    strengthFill: {
        height: "100%",
        borderRadius: 3,
    },
    restoreCard: {
        backgroundColor: colors.white,
        borderRadius: radius._24,
        paddingHorizontal: spacingX._20,
        paddingTop: spacingY._20,
    },
    startFreshBtn: {
        marginTop: spacingY._12,
        alignItems: "center",
        paddingVertical: verticalScale(6),
    },
});
