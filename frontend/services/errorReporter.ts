import * as Sentry from "@sentry/react-native";
import * as Device from "expo-device";
import Constants from "expo-constants";
import { Platform } from "react-native";
import axios from "axios";
import { API_URL, SENTRY_DSN } from "../constants";
import { uploadFileToCloudinary } from "./imageService";
import { getAuthToken } from "../utils/secureStore";

const getAuthHeaders = async () => {
    try {
        const token = await getAuthToken();
        return token ? { Authorization: `Bearer ${token}` } : {};
    } catch {
        return {};
    }
};

let isSentryInitialized = false;
let isRootUiMounted = false;
let isHandlingGlobalError = false;
const recentCapturedErrors = new Map<string, number>();

export const markRootUiMounted = () => {
    isRootUiMounted = true;
};

export interface DeviceDiagnostics {
    os: string;
    deviceModel: string;
    appVersion: string;
    platform: string;
    currentRoute?: string;
}

export interface BugReportInput {
    title: string;
    description: string;
    category?: "crash" | "ui_glitch" | "network" | "audio_call" | "auth" | "other";
    imageUri?: string | null;
    currentRoute?: string;
    userId?: string;
    userName?: string;
    userEmail?: string;
}

/**
 * Gather device and application diagnostics
 */
export const getDeviceDiagnostics = (currentRoute?: string): DeviceDiagnostics => {
    const osName = Device.osName || Platform.OS;
    const osVersion = Device.osVersion || `${Platform.Version}`;
    const modelName = Device.modelName || (Platform.OS === "android" ? "Android Device" : "iOS Device");
    const appVersion = Constants.expoConfig?.version || "5.0.1";

    return {
        os: `${osName} ${osVersion}`,
        deviceModel: modelName,
        appVersion,
        platform: Platform.OS,
        currentRoute,
    };
};

export const scrubTelemetryText = (input: string): string => {
    return input
        .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, "Bearer [REDACTED]")
        .replace(/eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, "[REDACTED_JWT]")
        .replace(/("?(?:password|secret|secretKey|token|apiKey|authorization|pin)"?\s*[:=]\s*)"[^"]*"/gi, '$1"[REDACTED]"')
        .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[REDACTED_EMAIL]")
        .replace(/\+?\d[\d\s\-()]{8,18}\d/g, "[REDACTED_PHONE]");
};

const scrubUnknown = (val: any, depth = 0): any => {
    if (depth > 6 || val === null || val === undefined) return val;
    if (typeof val === "string") return scrubTelemetryText(val);
    if (Array.isArray(val)) return val.map((item) => scrubUnknown(item, depth + 1));
    if (typeof val === "object") {
        const out: Record<string, any> = {};
        for (const [k, v] of Object.entries(val)) {
            if (/^(password|secret|secretKey|token|authToken|authorization|cookie|pin|e2ee|privateKey|email|phoneNumber)$/i.test(k)) {
                out[k] = "[REDACTED]";
            } else {
                out[k] = scrubUnknown(v, depth + 1);
            }
        }
        return out;
    }
    return val;
};

/**
 * Initialize Sentry Crash Reporting
 */
export const initSentry = () => {
    if (isSentryInitialized) return;

    if (!SENTRY_DSN) {
        console.warn("[Sentry] No Sentry DSN provided. Crash monitoring disabled.");
        return;
    }

    try {
        Sentry.init({
            dsn: SENTRY_DSN,
            debug: false,
            sendDefaultPii: false,
            enableAutoSessionTracking: true,
            tracesSampleRate: 0.2,
            attachStacktrace: true,
            beforeSend(event) {
                const diag = getDeviceDiagnostics();
                event.tags = {
                    ...event.tags,
                    app_version: diag.appVersion,
                    device_model: diag.deviceModel,
                    os: diag.os,
                };
                if (event.user) {
                    event.user = { id: event.user.id };
                }
                if (event.request?.headers) {
                    event.request.headers = scrubUnknown(event.request.headers);
                }
                if (event.extra) {
                    event.extra = scrubUnknown(event.extra);
                }
                if (Array.isArray(event.breadcrumbs)) {
                    event.breadcrumbs = event.breadcrumbs.map((b) => ({
                        ...b,
                        message: typeof b.message === "string" ? scrubTelemetryText(b.message) : b.message,
                        data: b.data ? scrubUnknown(b.data) : b.data,
                    }));
                }
                if (event.message) {
                    event.message = scrubTelemetryText(event.message);
                }
                return event;
            },
        });

        isSentryInitialized = true;
    } catch (err) {
        console.error("[Sentry] Failed to initialize Sentry:", err instanceof Error ? err.message : "init error");
    }
};

/**
 * Set anonymized user context in Sentry (never send email or username PII)
 */
export const setSentryUser = (user: { id?: string; _id?: string; name?: string; email?: string } | null) => {
    if (!isSentryInitialized) return;
    try {
        if (!user) {
            Sentry.setUser(null);
            return;
        }

        const userId = user._id || user.id || "anonymous";
        Sentry.setUser({ id: userId });
    } catch {
        // Ignore Sentry errors if SDK is inactive
    }
};

/**
 * Dispatches an exception to both Sentry and the Backend Ingestion API
 */
export const captureAppException = async (
    error: any,
    context?: {
        message?: string;
        currentRoute?: string;
        isFatal?: boolean;
    }
) => {
    try {
        const dedupeKey = `${context?.message || ""}|${error?.message || String(error)}`.slice(0, 240);
        const now = Date.now();
        const prevTs = recentCapturedErrors.get(dedupeKey) || 0;
        if (now - prevTs < 4000) {
            return;
        }
        recentCapturedErrors.set(dedupeKey, now);
        if (recentCapturedErrors.size > 40) {
            const firstKey = recentCapturedErrors.keys().next().value;
            if (firstKey) recentCapturedErrors.delete(firstKey);
        }

        console.error("[ErrorReporter] Capturing exception:", error);

        // 1. Send to Sentry
        if (isSentryInitialized) {
            Sentry.captureException(error, {
                extra: {
                    contextMessage: context?.message,
                    currentRoute: context?.currentRoute,
                    isFatal: context?.isFatal,
                },
            });
        }

        // 2. Dispatch to Backend DB
        const diagnostics = getDeviceDiagnostics(context?.currentRoute);
        const title = scrubTelemetryText(context?.message || error?.message || "Unhandled App Exception");
        let serializedError = "";
        if (!error?.stack) {
            if (typeof error === "string") {
                serializedError = error;
            } else {
                try {
                    serializedError = JSON.stringify(error);
                } catch {
                    serializedError = String(error);
                }
            }
        }
        const stackTrace = scrubTelemetryText(error?.stack || serializedError);

        const headers = await getAuthHeaders();
        await axios.post(
            `${API_URL}/api/errors/report`,
            {
                title: `[Auto-Captured] ${title}`,
                description: stackTrace ? stackTrace.slice(0, 4000) : "No stack trace provided",
                type: context?.isFatal ? "crash" : "unhandled_promise",
                category: "crash",
                stackTrace,
                deviceInfo: diagnostics,
            },
            { headers, timeout: 8000 }
        );
    } catch (dispatchErr) {
        // Silently catch so telemetry failure never creates a crash loop
        console.warn("[ErrorReporter] Failed to dispatch error to backend:", dispatchErr);
    }
};

/**
 * Submit a user-reported bug or feedback
 */
export const submitUserBugReport = async (input: BugReportInput): Promise<{ success: boolean; msg: string }> => {
    try {
        let uploadedImageUrl: string | undefined = undefined;

        // Upload screenshot to Cloudinary if attached
        if (input.imageUri) {
            try {
                const uploadRes = await uploadFileToCloudinary({ uri: input.imageUri }, "bydrop_user_bug_reports");
                if (uploadRes.success && uploadRes.data) {
                    uploadedImageUrl = uploadRes.data;
                }
            } catch (imgErr) {
                console.warn("[ErrorReporter] Screenshot upload failed, submitting report without image:", imgErr);
            }
        }

        const diagnostics = getDeviceDiagnostics(input.currentRoute);

        // 1. Send User Feedback to Sentry (scrubbed of PII)
        if (isSentryInitialized) {
            try {
                Sentry.captureFeedback({
                    message: scrubTelemetryText(`[${input.category?.toUpperCase() || "BUG"}] ${input.title}\n\n${input.description}`),
                });
            } catch (sentryFeedbackErr) {
                console.warn("[ErrorReporter] Sentry feedback capture failed:", sentryFeedbackErr instanceof Error ? sentryFeedbackErr.message : "error");
            }
        }

        // 2. Submit to Backend API
        const payload = {
            title: input.title.trim(),
            description: input.description.trim(),
            category: input.category || "other",
            type: "bug_report",
            screenshotBase64: uploadedImageUrl,
            deviceInfo: diagnostics,
        };

        const headers = await getAuthHeaders();
        const response = await axios.post(`${API_URL}/api/errors/report`, payload, {
            headers,
            timeout: 15000,
        });

        if (response.data && response.data.success) {
            return { success: true, msg: response.data.msg || "Report submitted successfully. Thank you!" };
        } else {
            return { success: false, msg: response.data?.msg || "Could not submit report." };
        }
    } catch (err: any) {
        console.error("[ErrorReporter] Error submitting bug report:", err);
        return {
            success: false,
            msg: err.response?.data?.msg || err.message || "Failed to submit report. Please try again.",
        };
    }
};

/**
 * Global JavaScript exception and unhandled promise handler
 */
export const setupGlobalErrorHandlers = () => {
    const g = (typeof globalThis !== "undefined" ? globalThis : {}) as any;
    const defaultHandler = g.ErrorUtils?.getGlobalHandler?.();

    if (g.ErrorUtils) {
        g.ErrorUtils.setGlobalHandler((error: any, isFatal?: boolean) => {
            if (isHandlingGlobalError) return;
            isHandlingGlobalError = true;
            try {
                console.error(`[Global Error] isFatal=${isFatal}:`, error);
                captureAppException(error, {
                    message: isFatal ? "Fatal Global JS Error" : "Global JS Error",
                    isFatal,
                });

                // Always forward real fatality to native crash handlers so corrupted state is never masked.
                if (typeof defaultHandler === "function") {
                    defaultHandler(error, isFatal);
                }
            } finally {
                isHandlingGlobalError = false;
            }
        });
    }

    // Track unhandled promise rejections safely without terminating UI
    try {
        const hermesInternal = g.HermesInternal;
        if (hermesInternal?.enablePromiseRejectionTracker) {
            hermesInternal.enablePromiseRejectionTracker({
                allRejections: true,
                onUnhandled: (_id: number, rejection: any) => {
                    captureAppException(rejection instanceof Error ? rejection : new Error(String(rejection)), {
                        message: "Unhandled Promise Rejection",
                        isFatal: false,
                    });
                },
            });
        } else if (typeof g.addEventListener === "function") {
            g.addEventListener("unhandledrejection", (event: any) => {
                const reason = event?.reason;
                captureAppException(reason instanceof Error ? reason : new Error(String(reason || "Promise rejected")), {
                    message: "Unhandled Promise Rejection",
                    isFatal: false,
                });
            });
        }
    } catch {
        // Ignore if runtime does not expose promise rejection hooks
    }
};
