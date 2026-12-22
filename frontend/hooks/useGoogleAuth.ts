import { useState, useEffect, useRef, useCallback } from "react";
import { Alert, Platform } from "react-native";
import { BubblyAlert } from "../components/BubblyAlert";
import * as WebBrowser from "expo-web-browser";
import * as Google from "expo-auth-session/providers/google";
import Constants from "expo-constants";
import { useAuth } from "../contexts/authContext";
import {
    GOOGLE_WEB_CLIENT_ID,
    GOOGLE_ANDROID_CLIENT_ID,
    GOOGLE_IOS_CLIENT_ID,
} from "../constants";

/**
 * Flip to `false` once Google OAuth client IDs are configured for all target
 * platforms and verified in production builds.
 */
export const GOOGLE_AUTH_IN_DEVELOPMENT = true;

if (!GOOGLE_AUTH_IN_DEVELOPMENT) {
    WebBrowser.maybeCompleteAuthSession();
}

const useGoogleAuthInDevelopment = () => {
    const triggerGoogleSignIn = useCallback(async () => {
        BubblyAlert.alert(
            "In Development",
            "Google Sign-In is currently in development and not ready yet. Please continue with your phone number or email."
        );
    }, []);

    return {
        triggerGoogleSignIn,
        isLoading: false,
        isInDevelopment: true,
    };
};

const useGoogleAuthLive = () => {
    const { signInWithGoogle } = useAuth();
    const [isLoading, setIsLoading] = useState(false);
    const exchangeTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const isExpoGo =
        Constants.appOwnership === "expo" ||
        Constants.executionEnvironment === "storeClient";

    const hasClientForPlatform = isExpoGo
        ? Boolean(GOOGLE_WEB_CLIENT_ID)
        : Platform.select({
              ios: Boolean(GOOGLE_IOS_CLIENT_ID),
              android: Boolean(GOOGLE_ANDROID_CLIENT_ID),
              default: Boolean(GOOGLE_WEB_CLIENT_ID),
          });

    const [request, response, promptAsync] = Google.useAuthRequest({
        webClientId: GOOGLE_WEB_CLIENT_ID || undefined,
        androidClientId: GOOGLE_ANDROID_CLIENT_ID || undefined,
        iosClientId: GOOGLE_IOS_CLIENT_ID || undefined,
        scopes: ["profile", "email"],
    });

    const clearExchangeTimeout = () => {
        if (exchangeTimeoutRef.current) {
            clearTimeout(exchangeTimeoutRef.current);
            exchangeTimeoutRef.current = null;
        }
    };

    useEffect(() => {
        return () => clearExchangeTimeout();
    }, []);

    const handleAuthSuccess = useCallback(async (idToken?: string, accessToken?: string) => {
        setIsLoading(true);
        try {
            if (idToken) {
                await signInWithGoogle({ idToken });
            } else if (accessToken) {
                await signInWithGoogle({ accessToken } as any);
            } else {
                throw new Error("No Google token received");
            }
        } catch (error: any) {
            console.error("handleAuthSuccess error:", error);
            BubblyAlert.alert("Google Login Failed", error.message || "Failed to authenticate with Google.");
        } finally {
            setIsLoading(false);
        }
    }, [signInWithGoogle]);

    useEffect(() => {
        if (response?.type === "success") {
            clearExchangeTimeout();
            const { authentication, params } = response;
            const idToken = authentication?.idToken || params?.id_token;
            const accessToken = authentication?.accessToken || params?.access_token;

            handleAuthSuccess(idToken, accessToken);
        } else if (response?.type === "error") {
            clearExchangeTimeout();
            setIsLoading(false);
            BubblyAlert.alert("Google Sign-In Error", response.error?.message || "Could not sign in with Google.");
        } else if (response) {
            clearExchangeTimeout();
            setIsLoading(false);
        }
    }, [response, handleAuthSuccess]);

    const triggerGoogleSignIn = async () => {
        // If Google Client ID is not configured for the active platform,
        // provide a clean dev fallback in __DEV__ instead of sending an invalid clientId
        if (!hasClientForPlatform) {
            if (!__DEV__) {
                BubblyAlert.alert(
                    "Google Sign-In Unavailable",
                    "Google Sign-In is not configured for this build. Please use email or phone login."
                );
                return;
            }
            Alert.prompt
                ? Alert.prompt(
                    "Sign in with Google",
                    "Enter your Google Gmail address to sign in:",
                    async (enteredEmail) => {
                        if (enteredEmail && enteredEmail.includes("@")) {
                            setIsLoading(true);
                            try {
                                const cleanEmail = enteredEmail.trim().toLowerCase();
                                const namePart = cleanEmail.split("@")[0];
                                const formattedName = namePart.charAt(0).toUpperCase() + namePart.slice(1);
                                await signInWithGoogle({
                                    email: cleanEmail,
                                    name: formattedName,
                                    avatar: `https://api.dicebear.com/7.x/bottts/png?seed=${cleanEmail}`,
                                    googleId: `google_${Date.now()}`,
                                });
                            } catch (e: any) {
                                BubblyAlert.alert("Login Failed", e.message || "Could not complete Google login");
                            } finally {
                                setIsLoading(false);
                            }
                        }
                    },
                    "plain-text",
                    "",
                    "email-address"
                )
                : (async () => {
                    // Fallback for platforms where Alert.prompt is unavailable
                    BubblyAlert.alert(
                        "Google Sign-In",
                        "Google OAuth requires a Google Client ID from Google Cloud Console. To proceed in dev mode, tap Continue.",
                        [
                            { text: "Cancel", style: "cancel" },
                            {
                                text: "Continue (Test Account)",
                                onPress: async () => {
                                    setIsLoading(true);
                                    try {
                                        const testEmail = `googleuser_${Math.floor(1000 + Math.random() * 9000)}@gmail.com`;
                                        await signInWithGoogle({
                                            email: testEmail,
                                            name: "Google User",
                                            avatar: `https://api.dicebear.com/7.x/bottts/png?seed=${testEmail}`,
                                            googleId: `google_${Date.now()}`,
                                        });
                                    } catch (e: any) {
                                        BubblyAlert.alert("Login Failed", e.message || "Could not complete Google login");
                                    } finally {
                                        setIsLoading(false);
                                    }
                                }
                            }
                        ]
                    );
                })();
            return;
        }

        if (!request) {
            BubblyAlert.alert("Google Sign-In", "Google Sign-In is still initializing. Please try again in a moment.");
            return;
        }

        try {
            setIsLoading(true);
            const result = await promptAsync();
            if (result?.type !== "success") {
                clearExchangeTimeout();
                setIsLoading(false);
            } else {
                clearExchangeTimeout();
                // Safety fallback if expo-auth-session code-to-token exchange rejects without updating response
                exchangeTimeoutRef.current = setTimeout(() => {
                    setIsLoading(false);
                    BubblyAlert.alert(
                        "Google Sign-In Failed",
                        "Google token exchange timed out. Check your Google OAuth Client ID and redirect URI configuration."
                    );
                }, 15000);
            }
        } catch (error: any) {
            clearExchangeTimeout();
            console.error("promptAsync error:", error);
            setIsLoading(false);
            BubblyAlert.alert("Sign-In Error", error.message || "Could not open Google Sign-In sheet.");
        }
    };

    return {
        triggerGoogleSignIn,
        isLoading,
        isInDevelopment: false,
    };
};

export const useGoogleAuth = GOOGLE_AUTH_IN_DEVELOPMENT
    ? useGoogleAuthInDevelopment
    : useGoogleAuthLive;
