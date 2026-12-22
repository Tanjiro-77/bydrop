import {
    StyleSheet, View, KeyboardAvoidingView,
    ScrollView, Pressable, Modal,
    TouchableOpacity, ActivityIndicator, TextInput
} from 'react-native'
import { BubblyAlert } from "../../components/BubblyAlert"
import React, { useRef, useState } from 'react'
import ScreenWrapper from "../../components/ScreenWrapper"
import Typo from "../../components/Typo"
import { colors, radius, spacingX, spacingY } from "../../constants/theme"
import { API_URL } from "../../constants"
import BackButton from "../../components/BackButton"
import Input from "../../components/Input"
import * as Icons from "phosphor-react-native"
import { verticalScale } from "../../utils/styling"
import { useRouter } from "expo-router"
import Button from "../../components/Button"
import { useAuth } from "../../contexts/authContext"
import Animated, { FadeInDown, FadeInUp } from 'react-native-reanimated'
import { GoogleIcon } from "../../components/GoogleIcon"
import { useGoogleAuth } from "../../hooks/useGoogleAuth"
import AuthLegalFooter from "../../components/AuthLegalFooter"
import { SUPPORT_EMAIL } from "../../components/LegalDocumentView"
import { hapticTap } from "../../utils/haptics"

const Login = () => {

    const emailRef = useRef("");
    const phoneRef = useRef("");
    const passwordRef = useRef("");
    const passwordInputRef = useRef<TextInput | null>(null);
    const [loginMethod, setLoginMethod] = useState<'phone' | 'email'>('phone');
    const [showPassword, setShowPassword] = useState(false);
    const [isLoading, setIsLoading] = useState(false);
    const [showResetModal, setShowResetModal] = useState(false);
    const [resetStep, setResetStep] = useState<"request" | "confirm">("request");
    const [resetEmail, setResetEmail] = useState("");
    const [resetToken, setResetToken] = useState("");
    const [resetNewPassword, setResetNewPassword] = useState("");
    const [resetLoading, setResetLoading] = useState(false);
    const router = useRouter();

    const openResetModal = () => {
        hapticTap("medium");
        setResetEmail(emailRef.current.trim());
        setResetToken("");
        setResetNewPassword("");
        setResetStep("request");
        setShowResetModal(true);
    };

    const handleRequestResetCode = async () => {
        const cleanEmail = resetEmail.trim().toLowerCase();
        if (!cleanEmail || !cleanEmail.includes("@")) {
            hapticTap("error");
            BubblyAlert.alert("Enter Email", "Please enter a valid registered email address.");
            return;
        }
        setResetLoading(true);
        try {
            const res = await fetch(`${API_URL}/auth/password-reset/request`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ email: cleanEmail }),
            });
            const json = await res.json().catch(() => null);
            if (!res.ok) {
                BubblyAlert.alert("Reset Failed", json?.msg || "Could not process password reset request.");
                return;
            }
            hapticTap("success");
            if (json?.emailDeliveryConfigured === false) {
                BubblyAlert.alert(
                    "Email Delivery Not Configured",
                    json?.msg ||
                        `Password reset email delivery is not configured on this server. Please contact support at ${SUPPORT_EMAIL} for help accessing your account.`
                );
                return;
            }
            BubblyAlert.alert("Check Your Email", json?.msg || "A single-use reset code has been sent.");
            setResetStep("confirm");
        } catch {
            BubblyAlert.alert("Connection Error", "Could not reach the server. Please try again.");
        } finally {
            setResetLoading(false);
        }
    };

    const handleConfirmPasswordReset = async () => {
        const cleanEmail = resetEmail.trim().toLowerCase();
        const cleanToken = resetToken.trim();
        if (!cleanEmail || !cleanEmail.includes("@")) {
            BubblyAlert.alert("Invalid Email", "Please enter your account email address.");
            return;
        }
        if (!/^[a-f0-9]{64}$/i.test(cleanToken)) {
            BubblyAlert.alert("Invalid Code", "Paste the exact 64-character reset code from your email.");
            return;
        }
        if (resetNewPassword.length < 8) {
            BubblyAlert.alert("Weak Password", "New password must be at least 8 characters long.");
            return;
        }
        setResetLoading(true);
        try {
            const res = await fetch(`${API_URL}/auth/password-reset/confirm`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    email: cleanEmail,
                    token: cleanToken,
                    newPassword: resetNewPassword,
                }),
            });
            const json = await res.json().catch(() => null);
            if (!res.ok || !json?.success) {
                hapticTap("error");
                BubblyAlert.alert("Reset Failed", json?.msg || "Invalid or expired reset code.");
                return;
            }
            hapticTap("celebration");
            setShowResetModal(false);
            BubblyAlert.alert("Password Reset", "Your password has been updated. Please sign in with your new password.");
        } catch {
            BubblyAlert.alert("Connection Error", "Could not reach the server. Please try again.");
        } finally {
            setResetLoading(false);
        }
    };
    const { signIn, signInWithPhone } = useAuth();
    const { triggerGoogleSignIn, isLoading: isGoogleLoading, isInDevelopment: isGoogleInDev } = useGoogleAuth();

    const handleSubmit = async () => {
        const cleanPassword = passwordRef.current;

        if (loginMethod === 'phone') {
            const cleanPhone = phoneRef.current.trim();
            if (!cleanPhone || !cleanPassword) {
                hapticTap("error");
                BubblyAlert.alert('Log In', "Please enter your phone number and password");
                return;
            }
            try {
                setIsLoading(true);
                await signInWithPhone(cleanPhone, cleanPassword);
                hapticTap("celebration");
            } catch (error: any) {
                hapticTap("error");
                BubblyAlert.alert("Login Error", error.message);
            } finally {
                setIsLoading(false);
            }
            return;
        }

        const cleanEmail = emailRef.current.trim().toLowerCase();
        if (!cleanEmail || !cleanPassword) {
            hapticTap("error");
            BubblyAlert.alert('Log In', "Please fill all the fields");
            return;
        }
        try {
            setIsLoading(true);
            await signIn(cleanEmail, cleanPassword);
            hapticTap("celebration");
        } catch (error: any) {
            hapticTap("error");
            BubblyAlert.alert("Login Error", error.message);
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <ScreenWrapper showPattern={true}>
            <KeyboardAvoidingView
                style={styles.container}
                behavior="padding"
            >

                    {/* Header */}
                    <Animated.View
                        entering={FadeInDown.duration(240)}
                        style={styles.header}
                    >
                        <BackButton iconSize={24} />
                    </Animated.View>

                    {/* White sheet */}
                    <Animated.View
                        entering={FadeInUp.duration(280).delay(40)}
                        style={styles.content}
                    >
                        <ScrollView
                            contentContainerStyle={styles.form}
                            showsVerticalScrollIndicator={false}
                            keyboardShouldPersistTaps="handled"
                        >

                            {/* Title block */}
                            <View style={styles.titleBlock}>
                                <Typo size={30} fontWeight="800" color={colors.neutral900}>
                                    Welcome Back
                                </Typo>
                                <Typo size={14} color={colors.neutral400} fontWeight="400">
                                    Sign in to continue to Bydrop
                                </Typo>
                            </View>

                            {/* Method Switcher (Phone Number | Email) */}
                            <View style={styles.methodTabs}>
                                <TouchableOpacity
                                    style={[styles.methodTab, loginMethod === 'phone' && styles.methodTabActive]}
                                    onPress={() => {
                                        hapticTap("medium");
                                        emailRef.current = "";
                                        setLoginMethod('phone');
                                    }}
                                    activeOpacity={0.8}
                                >
                                    <Icons.Phone size={15} color={loginMethod === 'phone' ? colors.neutral900 : colors.neutral500} weight="bold" />
                                    <Typo size={13} fontWeight={loginMethod === 'phone' ? "700" : "600"} color={loginMethod === 'phone' ? colors.neutral900 : colors.neutral500}>
                                        Phone Number
                                    </Typo>
                                </TouchableOpacity>
                                <TouchableOpacity
                                    style={[styles.methodTab, loginMethod === 'email' && styles.methodTabActive]}
                                    onPress={() => {
                                        hapticTap("medium");
                                        phoneRef.current = "";
                                        setLoginMethod('email');
                                    }}
                                    activeOpacity={0.8}
                                >
                                    <Icons.At size={15} color={loginMethod === 'email' ? colors.neutral900 : colors.neutral500} weight="bold" />
                                    <Typo size={13} fontWeight={loginMethod === 'email' ? "700" : "600"} color={loginMethod === 'email' ? colors.neutral900 : colors.neutral500}>
                                        Email
                                    </Typo>
                                </TouchableOpacity>
                            </View>

                            {/* Fields */}
                            <View style={styles.fields}>
                                {loginMethod === 'phone' ? (
                                    <View key="phone-group" style={styles.fieldGroup}>
                                        <Typo size={12} fontWeight="600" color={colors.neutral500} style={styles.label}>
                                            PHONE NUMBER
                                        </Typo>
                                        <Input
                                            key="phone-input"
                                            placeholder="+91 98765 43210"
                                            keyboardType="phone-pad"
                                            autoCapitalize="none"
                                            autoComplete="tel"
                                            textContentType="telephoneNumber"
                                            returnKeyType="next"
                                            onSubmitEditing={() => passwordInputRef.current?.focus()}
                                            onChangeText={(value: string) => phoneRef.current = value}
                                            icon={
                                                <Icons.Phone
                                                    size={verticalScale(20)}
                                                    color={colors.neutral400}
                                                    weight="regular"
                                                />
                                            }
                                        />
                                    </View>
                                ) : (
                                    <View key="email-group" style={styles.fieldGroup}>
                                        <Typo size={12} fontWeight="600" color={colors.neutral500} style={styles.label}>
                                            EMAIL
                                        </Typo>
                                        <Input
                                            key="email-input"
                                            placeholder="you@email.com"
                                            keyboardType="email-address"
                                            autoCapitalize="none"
                                            autoCorrect={false}
                                            autoComplete="email"
                                            textContentType="emailAddress"
                                            returnKeyType="next"
                                            onSubmitEditing={() => passwordInputRef.current?.focus()}
                                            onChangeText={(value: string) => emailRef.current = value}
                                            icon={
                                                <Icons.At
                                                    size={verticalScale(20)}
                                                    color={colors.neutral400}
                                                    weight="regular"
                                                />
                                            }
                                        />
                                    </View>
                                )}

                                <View style={styles.fieldGroup}>
                                    {/* Label row with forgot password inline */}
                                    <View style={styles.labelRow}>
                                        <Typo size={12} fontWeight="600" color={colors.neutral500} style={styles.label}>
                                            PASSWORD
                                        </Typo>
                                        <Pressable
                                            onPress={openResetModal}
                                            style={({ pressed }) => pressed && { opacity: 0.5 }}
                                        >
                                            <Typo size={12} fontWeight="600" color={colors.neutral400}>
                                                Forgot?
                                            </Typo>
                                        </Pressable>
                                    </View>
                                    <Input
                                        inputRef={passwordInputRef}
                                        placeholder="Your password"
                                        secureTextEntry={!showPassword}
                                        autoComplete="password"
                                        textContentType="password"
                                        returnKeyType="done"
                                        onSubmitEditing={handleSubmit}
                                        onChangeText={(value: string) => passwordRef.current = value}
                                        icon={
                                            <Icons.Lock
                                                size={verticalScale(20)}
                                                color={colors.neutral400}
                                                weight="regular"
                                            />
                                        }
                                        rightIcon={
                                            <TouchableOpacity
                                                onPress={() => {
                                                    hapticTap("medium");
                                                    setShowPassword(prev => !prev);
                                                }}
                                                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                                                activeOpacity={0.7}
                                            >
                                                {showPassword ? (
                                                    <Icons.EyeSlash size={verticalScale(19)} color={colors.neutral500} weight="regular" />
                                                ) : (
                                                    <Icons.Eye size={verticalScale(19)} color={colors.neutral500} weight="regular" />
                                                )}
                                            </TouchableOpacity>
                                        }
                                    />
                                </View>
                            </View>

                            {/* CTA */}
                            <View style={styles.ctaBlock}>
                                <Button
                                    loading={isLoading}
                                    onPress={handleSubmit}
                                    style={styles.loginBtn}
                                >
                                    <Typo fontWeight="800" color={colors.neutral900} size={16}>
                                        Sign In
                                    </Typo>
                                </Button>

                                {/* Divider */}
                                <View style={styles.dividerRow}>
                                    <View style={styles.dividerLine} />
                                    <Typo size={12} color={colors.neutral400}>or</Typo>
                                    <View style={styles.dividerLine} />
                                </View>

                                {/* Google Sign-In Button */}
                                <TouchableOpacity
                                    style={[
                                        styles.googleBtn,
                                        isGoogleInDev && styles.googleBtnInDev,
                                    ]}
                                    onPress={() => {
                                        hapticTap(isGoogleInDev ? "light" : "heavy");
                                        triggerGoogleSignIn();
                                    }}
                                    activeOpacity={0.8}
                                    disabled={isGoogleLoading || isLoading}
                                    accessibilityRole="button"
                                    accessibilityLabel={
                                        isGoogleInDev
                                            ? "Continue with Google, currently in development"
                                            : "Continue with Google"
                                    }
                                    accessibilityState={{ disabled: isGoogleLoading || isLoading || isGoogleInDev }}
                                >
                                    {isGoogleLoading ? (
                                        <ActivityIndicator size="small" color={colors.neutral800} />
                                    ) : (
                                        <>
                                            <View style={isGoogleInDev ? styles.googleIconMuted : undefined}>
                                                <GoogleIcon size={20} />
                                            </View>
                                            <Typo
                                                size={15}
                                                fontWeight="700"
                                                color={isGoogleInDev ? colors.neutral500 : colors.neutral800}
                                            >
                                                Continue with Google
                                            </Typo>
                                            {isGoogleInDev && (
                                                <View style={styles.inDevBadge}>
                                                    <Typo size={10} fontWeight="800" color={colors.neutral600} style={styles.inDevBadgeText}>
                                                        IN DEV
                                                    </Typo>
                                                </View>
                                            )}
                                        </>
                                    )}
                                </TouchableOpacity>

                                {/* Register link */}
                                <View style={styles.footer}>
                                    <Typo size={14} color={colors.neutral500}>
                                        Don&apos;t have an account?
                                    </Typo>
                                    <Pressable
                                        onPress={() => {
                                            hapticTap("medium");
                                            router.push("/(auth)/register");
                                        }}
                                        style={({ pressed }) => pressed && { opacity: 0.6 }}
                                    >
                                        <Typo size={14} fontWeight="700" color={colors.neutral900}>
                                            Sign Up
                                        </Typo>
                                    </Pressable>
                                </View>

                                {/* Privacy Policy & Security */}
                                <AuthLegalFooter actionLabel="By signing in, you agree to our" />
                            </View>

                        </ScrollView>
                    </Animated.View>

            </KeyboardAvoidingView>

            {/* Password Reset Modal (Step 1: Request Code, Step 2: Confirm Reset) */}
            <Modal
                visible={showResetModal}
                transparent
                animationType="fade"
                onRequestClose={() => setShowResetModal(false)}
            >
                <View style={styles.resetBackdrop}>
                    <View style={styles.resetCard}>
                        <View style={styles.resetHeaderRow}>
                            <Typo size={18} fontWeight="800" color={colors.neutral900}>
                                {resetStep === "request" ? "Reset Password" : "Enter Reset Code"}
                            </Typo>
                            <TouchableOpacity onPress={() => setShowResetModal(false)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                                <Icons.X size={20} color={colors.neutral500} weight="bold" />
                            </TouchableOpacity>
                        </View>
                        <Typo size={13} color={colors.neutral500} style={{ marginTop: 4, marginBottom: 14 }}>
                            {resetStep === "request"
                                ? "Enter your registered email to receive a single-use 15-minute reset code."
                                : "Paste the reset code from your email and choose a new password (8+ characters)."}
                        </Typo>
                        <Input
                            placeholder="Email address"
                            value={resetEmail}
                            onChangeText={setResetEmail}
                            autoCapitalize="none"
                            keyboardType="email-address"
                            containerStyle={{ marginBottom: 10 }}
                        />
                        {resetStep === "confirm" && (
                            <>
                                <Input
                                    placeholder="64-character reset code"
                                    value={resetToken}
                                    onChangeText={setResetToken}
                                    autoCapitalize="none"
                                    containerStyle={{ marginBottom: 10 }}
                                />
                                <Input
                                    placeholder="New password (min 8 characters)"
                                    value={resetNewPassword}
                                    onChangeText={setResetNewPassword}
                                    secureTextEntry
                                    containerStyle={{ marginBottom: 10 }}
                                />
                            </>
                        )}
                        <Button
                            loading={resetLoading}
                            onPress={resetStep === "request" ? handleRequestResetCode : handleConfirmPasswordReset}
                            style={{ ...styles.loginBtn, marginTop: 6 }}
                        >
                            <Typo size={15} fontWeight="800" color={colors.neutral900}>
                                {resetStep === "request" ? "Send Reset Code" : "Update Password"}
                            </Typo>
                        </Button>
                        <TouchableOpacity
                            onPress={() => setResetStep((s) => (s === "request" ? "confirm" : "request"))}
                            style={{ alignSelf: "center", marginTop: 12 }}
                        >
                            <Typo size={12.5} fontWeight="600" color={colors.neutral600}>
                                {resetStep === "request" ? "Already have a reset code?" : "Back to request code"}
                            </Typo>
                        </TouchableOpacity>
                    </View>
                </View>
            </Modal>
        </ScreenWrapper>
    )
}

export default Login

const styles = StyleSheet.create({
    container: {
        flex: 1,
        justifyContent: "space-between",
    },
    resetBackdrop: {
        flex: 1,
        backgroundColor: "rgba(0,0,0,0.55)",
        alignItems: "center",
        justifyContent: "center",
        paddingHorizontal: spacingX._20,
    },
    resetCard: {
        width: "100%",
        backgroundColor: colors.white,
        borderRadius: radius._20,
        padding: spacingX._20,
    },
    resetHeaderRow: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
    },

    // Header
    header: {
        paddingHorizontal: spacingX._20,
        paddingTop: spacingY._15,
        paddingBottom: spacingY._20,
        flexDirection: "row",
        alignItems: "center",
    },

    // White sheet
    content: {
        flex: 1,
        backgroundColor: colors.white,
        borderTopLeftRadius: radius._40,
        borderTopRightRadius: radius._40,
        borderCurve: "continuous",
        paddingHorizontal: spacingX._25,
        paddingTop: spacingY._30,
    },

    form: {
        gap: spacingY._25,
        paddingBottom: spacingY._30,
    },

    // Title
    titleBlock: {
        gap: spacingY._5,
    },

    // Method Tabs
    methodTabs: {
        flexDirection: "row",
        backgroundColor: colors.neutral100,
        borderRadius: radius._15,
        padding: 4,
        gap: 4,
    },
    methodTab: {
        flex: 1,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 6,
        paddingVertical: verticalScale(10),
        borderRadius: radius._12,
    },
    methodTabActive: {
        backgroundColor: colors.white,
        shadowColor: colors.black,
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.08,
        shadowRadius: 4,
        elevation: 2,
    },

    // Fields
    fields: {
        gap: spacingY._18,
    },
    fieldGroup: {
        gap: spacingY._5,
    },
    labelRow: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        marginLeft: 4,
        marginRight: 2,
    },
    label: {
        letterSpacing: 1.2,
        marginLeft: 4,
    },

    // CTA
    ctaBlock: {
        gap: spacingY._18,
        marginTop: spacingY._5,
    },
    loginBtn: {
        borderRadius: radius._15,
        height: verticalScale(52),
        shadowColor: colors.primary,
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.35,
        shadowRadius: 10,
        elevation: 5,
    },
    googleBtn: {
        height: verticalScale(52),
        borderRadius: radius._15,
        backgroundColor: colors.white,
        borderWidth: 1.5,
        borderColor: colors.neutral200,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: spacingX._10,
        shadowColor: colors.black,
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.06,
        shadowRadius: 6,
        elevation: 2,
    },
    googleBtnInDev: {
        backgroundColor: colors.neutral50,
        borderColor: colors.neutral200,
        borderStyle: "dashed",
        shadowOpacity: 0,
        elevation: 0,
    },
    googleIconMuted: {
        opacity: 0.5,
    },
    inDevBadge: {
        backgroundColor: colors.neutral200,
        borderRadius: radius._6,
        paddingHorizontal: 7,
        paddingVertical: 2,
        marginLeft: 2,
    },
    inDevBadgeText: {
        letterSpacing: 0.6,
    },

    // Divider
    dividerRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: spacingX._10,
    },
    dividerLine: {
        flex: 1,
        height: 1,
        backgroundColor: colors.neutral200,
    },

    // Footer
    footer: {
        flexDirection: "row",
        justifyContent: "center",
        alignItems: "center",
        gap: 6,
    },
})