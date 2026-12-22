import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { AuthContextProps, DecodedTokenProps, UserProps } from "../types";
import { useRouter } from "expo-router";
import { login, loginWithPhone, register, registerWithPhone, googleLogin } from "../services/authService";
import { updateUserPhoneNumber } from "../services/contactService";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { jwtDecode } from 'jwt-decode';
import { connectSocket, disconnectSocket, updateSocketAuth } from "../socket/socket";
import { markOnboardingCompleted } from "../hooks/useOnboarding";
import { clearMemoryChatCache } from "../utils/chatCache";
import { clearFeatureMemoryCache } from "../utils/featureStorage";
import {
    bootstrapAndSyncPreferences,
    clearPreferencesSession,
} from "../services/preferencesService";
import { clearAllRemindersOnSignOut } from "../services/reminderService";
import {
    registerForPushNotificationsAsync,
    unregisterPushTokenAsync,
} from "../services/notificationService";
import {
    checkServerBackupAvailable,
    clearE2EESessionCaches,
    hasLocalIdentityKey,
    publishMyPublicKey,
} from "../utils/e2ee";
import { getAuthToken, storeAuthToken, removeAuthToken, runMigrations } from "../utils/secureStore";
import { API_URL } from "../constants";


export const AuthContext = createContext<AuthContextProps>({
    token: null,
    user: null,
    isLoading: true,
    signIn: async () => { },
    signInWithPhone: async () => { },
    signInWithGoogle: async () => { },
    signUp: async () => { },
    signUpWithPhone: async () => { },
    signOut: async () => { },
    updateToken: async () => { },
    updateUserPhone: async () => { },
});

export const AuthProvider = ({ children }: { children: ReactNode }) => {
    const [token, setToken] = useState<string | null>(null);
    const [user, setUser] = useState<UserProps | null>(null);
    const [isLoading, setIsLoading] = useState<boolean>(true);
    const [needsKeyBackupRestore, setNeedsKeyBackupRestore] = useState<boolean>(false);

    const hydrateE2EEKeysOrPromptRestore = useCallback(async (userId: string, authToken: string) => {
        try {
            const hasLocal = await hasLocalIdentityKey(userId);
            if (hasLocal) {
                setNeedsKeyBackupRestore(false);
                await publishMyPublicKey(userId, authToken).catch(() => {});
                return;
            }
            const hasServerBackup = await checkServerBackupAvailable(authToken);
            if (hasServerBackup) {
                setNeedsKeyBackupRestore(true);
            } else {
                setNeedsKeyBackupRestore(false);
                await publishMyPublicKey(userId, authToken).catch(() => {});
            }
        } catch {
            // ignore key hydration errors gracefully
        }
    }, []);
    const router = useRouter();

    const loadToken = useCallback(async () => {
        try {
            // Run migrations first (non-blocking)
            runMigrations().catch(() => {});

            // Try SecureStore first (migrated tokens)
            let storedToken = await getAuthToken();

            // Fall back to AsyncStorage for non-migrated users
            if (!storedToken) {
                const legacyToken = await AsyncStorage.getItem("token");
                if (legacyToken) {
                    // Migrate on read
                    try {
                        const decoded = jwtDecode<DecodedTokenProps>(legacyToken);
                        if (decoded?.user?.id) {
                            await storeAuthToken(legacyToken, decoded.user.id);
                            storedToken = legacyToken;
                        }
                    } catch {}
                }
            }

            if (storedToken) {
                const decoded = jwtDecode<DecodedTokenProps>(storedToken);
                const nowSec = Math.floor(Date.now() / 1000);
                const isExpired = typeof decoded?.exp === "number" && decoded.exp <= nowSec;
                if (decoded?.user?.id && !isExpired) {
                    setToken(storedToken);
                    setUser(decoded.user);
                    connectSocket().catch(() => {});
                    bootstrapAndSyncPreferences(storedToken, decoded.user.id).catch(() => {});
                    registerForPushNotificationsAsync(storedToken).catch(() => {});
                    hydrateE2EEKeysOrPromptRestore(decoded.user.id, storedToken).catch(() => {});
                } else {
                    await removeAuthToken();
                }
            }
        } catch {
            // Do not log raw token decode errors
        } finally {
            setIsLoading(false);
        }
    }, [hydrateE2EEKeysOrPromptRestore]);

    useEffect(() => {
        Promise.resolve().then(() => loadToken());
    }, [loadToken]);

    const updateToken = useCallback(async (nextToken: string) => {
        if (!nextToken) return;
        try {
            const decoded = jwtDecode<DecodedTokenProps>(nextToken);
            if (!decoded?.user?.id) return;
            setToken(nextToken);
            await storeAuthToken(nextToken, decoded.user.id);
            updateSocketAuth(nextToken);
            setUser(decoded.user);
        } catch (err) {
            console.warn("updateToken decode error:", err);
        }
    }, []);

    const establishAuthenticatedSession = useCallback(async (authToken: string): Promise<UserProps | null> => {
        const decoded = jwtDecode<DecodedTokenProps>(authToken);
        if (!decoded?.user?.id) {
            throw new Error("Invalid session token");
        }
        setToken(authToken);
        await storeAuthToken(authToken, decoded.user.id);
        updateSocketAuth(authToken);
        await markOnboardingCompleted();
        setUser(decoded.user);
        connectSocket().catch(() => {});
        bootstrapAndSyncPreferences(authToken, decoded.user.id).catch(() => {});
        registerForPushNotificationsAsync(authToken).catch(() => {});
        hydrateE2EEKeysOrPromptRestore(decoded.user.id, authToken).catch(() => {});
        return decoded.user;
    }, [hydrateE2EEKeysOrPromptRestore]);

    const routeAfterAuth = useCallback((_authUser: UserProps | null) => {
        try {
            router.replace("/(main)/home");
        } catch {}
    }, [router]);

    const signIn = useCallback(async (email: string, password: string) => {
        const response = await login(email, password);
        const nextUser = await establishAuthenticatedSession(response.token);
        routeAfterAuth(nextUser);
    }, [establishAuthenticatedSession, routeAfterAuth]);

    const signInWithPhone = useCallback(async (phoneNumber: string, password: string) => {
        const response = await loginWithPhone(phoneNumber, password);
        const nextUser = await establishAuthenticatedSession(response.token);
        routeAfterAuth(nextUser);
    }, [establishAuthenticatedSession, routeAfterAuth]);

    const signInWithGoogle = useCallback(async (payload: {
        idToken?: string;
        accessToken?: string;
        email?: string;
        name?: string;
        avatar?: string;
        googleId?: string;
    }) => {
        const response = await googleLogin(payload);
        const nextUser = await establishAuthenticatedSession(response.token);
        routeAfterAuth(nextUser);
    }, [establishAuthenticatedSession, routeAfterAuth]);

    const updateUserPhone = useCallback(async (phoneNumber: string, email?: string) => {
        if (!token) return;
        const res = await updateUserPhoneNumber(phoneNumber, token, email);
        if (!res.success) {
            throw new Error(res.msg || "Could not update contact details");
        }
        if (res.token) {
            await updateToken(res.token);
        } else {
            setUser(prev => prev ? {
                ...prev,
                phoneNumber: res.phoneNumber || phoneNumber,
                ...(res.email || email ? { email: res.email || email } : {}),
            } : prev);
        }
    }, [token, updateToken]);

    const signUp = useCallback(async (
        email: string,
        password: string,
        name: string,
        avatar?: string | null,
        phoneNumber?: string
    ) => {
        const response = await register(email, password, name, avatar, phoneNumber);
        const nextUser = await establishAuthenticatedSession(response.token);
        routeAfterAuth(nextUser);
    }, [establishAuthenticatedSession, routeAfterAuth]);

    const signUpWithPhone = useCallback(async (
        phoneNumber: string,
        password: string,
        name: string,
        avatar?: string | null,
        email?: string
    ) => {
        const response = await registerWithPhone(phoneNumber, password, name, avatar, email);
        const nextUser = await establishAuthenticatedSession(response.token);
        routeAfterAuth(nextUser);
    }, [establishAuthenticatedSession, routeAfterAuth]);

    const signOut = useCallback(async () => {
        const currentToken = token || (await getAuthToken().catch(() => null));
        setToken(null);
        setUser(null);
        setNeedsKeyBackupRestore(false);
        clearMemoryChatCache();
        clearFeatureMemoryCache();
        clearE2EESessionCaches();
        await clearPreferencesSession().catch(() => {});
        await clearAllRemindersOnSignOut().catch(() => {});
        await unregisterPushTokenAsync(currentToken).catch(() => {});
        if (currentToken) {
            await fetch(`${API_URL}/auth/logout`, {
                method: "POST",
                headers: { Authorization: `Bearer ${currentToken}` },
            }).catch(() => {});
        }
        await removeAuthToken();
        try {
            const keys = await AsyncStorage.getAllKeys();
            const sessionKeys = keys.filter(k =>
                k.startsWith('@bydrop_draft_') ||
                k.startsWith('@bydrop_outbox_') ||
                k.startsWith('@bydrop_scheduled_') ||
                k.startsWith('@bydrop_synced_contacts_') ||
                k.startsWith('@bydrop_cache_') ||
                k.startsWith('@bydrop_voice_transcript_') ||
                k === '@bydrop_incoming_ringtone_v1' ||
                k === '@bydrop_settings_bundle_global_v1'
            );
            if (sessionKeys.length > 0) {
                await AsyncStorage.multiRemove(sessionKeys);
            }
        } catch {}
        disconnectSocket();
        try {
            router.replace("/(auth)/welcome");
        } catch {}
    }, [token, router]);

    const markKeyBackupRestored = useCallback(() => {
        setNeedsKeyBackupRestore(false);
    }, []);

    const dismissKeyBackupRestore = useCallback(async (startFresh: boolean = false) => {
        setNeedsKeyBackupRestore(false);
        if (startFresh && user?.id) {
            await publishMyPublicKey(user.id, token, { rotateIfConflict: true }).catch(() => {});
        }
    }, [user?.id, token]);

    const value = useMemo<AuthContextProps>(() => ({
        token,
        user,
        isLoading,
        signIn,
        signInWithPhone,
        signInWithGoogle,
        signUp,
        signUpWithPhone,
        signOut,
        updateToken,
        updateUserPhone,
        needsKeyBackupRestore,
        markKeyBackupRestored,
        dismissKeyBackupRestore,
    }), [
        token,
        user,
        isLoading,
        signIn,
        signInWithPhone,
        signInWithGoogle,
        signUp,
        signUpWithPhone,
        signOut,
        updateToken,
        updateUserPhone,
        needsKeyBackupRestore,
        markKeyBackupRestored,
        dismissKeyBackupRestore,
    ]);

    return (
        <AuthContext.Provider value={value}>
            {children}
        </AuthContext.Provider>
    );
};

export const useAuth = () => useContext(AuthContext);