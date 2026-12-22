import { Request, Response } from "express";
import crypto from "crypto";
import User from "../modals/User";
import Conversation from "../modals/Conversation";
import SavedMessage from "../modals/SavedMessage";
import ScheduledMessage from "../modals/ScheduledMessage";
import Story from "../modals/Story";
import bcrypt from "bcryptjs";
import { generateToken } from "../utils/token";
import { normalizePhone, getLast10Digits } from "./contact.controller";
import { AuthRequest } from "../middleware/auth";
import { checkRateLimit } from "../utils/rateLimit";
import { getIO, userRoom } from "../socket/io";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const BCRYPT_ROUNDS = 12;
const RESET_TOKEN_TTL_MS = 15 * 60 * 1000;

function disconnectUserSockets(userId: string) {
    try {
        const io = getIO();
        io.in(userRoom(userId)).disconnectSockets(true);
    } catch {
        // Socket IO may not be initialized in unit tests
    }
}

const fetchWithTimeout = async (url: string, init?: RequestInit, timeoutMs = 8000): Promise<globalThis.Response> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        return await fetch(url, { ...init, signal: controller.signal });
    } finally {
        clearTimeout(timer);
    }
};

function sanitizeAvatarUrl(raw: unknown): string {
    if (typeof raw !== "string") return "";
    const trimmed = raw.trim().slice(0, 500);
    if (!trimmed) return "";
    try {
        const parsed = new URL(trimmed);
        return parsed.protocol === "https:" ? trimmed : "";
    } catch {
        return "";
    }
}

export const registerUser = async (req: Request, res: Response): Promise<void> => {
    try {
        const { email, password, name, avatar, phoneNumber } = req.body ?? {};
        if (typeof password !== "string" || typeof name !== "string") {
            res.status(400).json({ success: false, msg: "Invalid input fields" });
            return;
        }

        const hasEmail = typeof email === "string" && email.trim().length > 0;
        const hasPhone = typeof phoneNumber === "string" && phoneNumber.trim().length > 0;

        if (!hasEmail || !hasPhone) {
            res.status(400).json({
                success: false,
                msg: !hasEmail && !hasPhone
                    ? "Both email and phone number are required"
                    : !hasEmail
                    ? "Email address is required"
                    : "Phone number is required so friends can find you",
            });
            return;
        }

        const trimmedName = name.trim();
        const normalizedEmail = email.trim().toLowerCase();
        const cleanedPhone = normalizePhone(phoneNumber);

        if (!trimmedName || trimmedName.length > 70) {
            res.status(400).json({ success: false, msg: "Name must be between 1 and 70 characters" });
            return;
        }

        if (!EMAIL_REGEX.test(normalizedEmail)) {
            res.status(400).json({ success: false, msg: "Please enter a valid email address" });
            return;
        }

        if (cleanedPhone.length < 7 || cleanedPhone.length > 18) {
            res.status(400).json({ success: false, msg: "Phone number must be between 7 and 18 digits" });
            return;
        }

        if (password.length < 6) {
            res.status(400).json({ success: false, msg: "Password must be at least 6 characters long" });
            return;
        }

        if (password.length > 128) {
            res.status(400).json({ success: false, msg: "Password cannot exceed 128 characters" });
            return;
        }

        if (normalizedEmail) {
            const existingEmail = await User.findOne({ email: { $eq: normalizedEmail } });
            if (existingEmail) {
                res.status(400).json({ success: false, msg: "An account with this email already exists" });
                return;
            }
        }

        if (cleanedPhone) {
            const l10 = getLast10Digits(cleanedPhone);
            const phoneQuery: any[] = [{ phoneNumber: { $eq: cleanedPhone } }];
            if (l10.length >= 10) {
                phoneQuery.push({ phoneNumber: { $regex: `${l10}$` } });
            }
            const existingPhone = await User.findOne({ $or: phoneQuery });
            if (existingPhone) {
                res.status(400).json({ success: false, msg: "This phone number is already registered" });
                return;
            }
        }

        const safeAvatar = sanitizeAvatarUrl(avatar);

        // Create user with both email and phone number required for reliable contact discovery
        const userDoc: any = {
            email: normalizedEmail,
            phoneNumber: cleanedPhone,
            password,
            name: trimmedName,
            avatar: safeAvatar,
            authProvider: "local",
        };

        const user = new User(userDoc);

        // Hash the password with bcrypt cost >= 12
        const salt = await bcrypt.genSalt(BCRYPT_ROUNDS);
        user.password = await bcrypt.hash(password, salt);

        // Save the user
        await user.save();

        // Generate token
        const token = generateToken(user);

        res.status(201).json({
            success: true,
            token,
        });

    } catch (error: any) {
        console.error("registerUser error:", error instanceof Error ? error.message : "Unknown error");
        if (error?.code === 11000) {
            res.status(400).json({ success: false, msg: "An account with this email or phone number already exists" });
            return;
        }
        res.status(500).json({ success: false, msg: "Server error during registration" });
    }
};

export const loginUser = async (req: Request, res: Response): Promise<void> => {
    try {
        const { email, phoneNumber, password } = req.body ?? {};

        if (typeof password !== "string" || (!password)) {
            res.status(400).json({ success: false, msg: "Invalid Credentials" });
            return;
        }
        let user = null;
        let identifierKey = "";
        if (typeof phoneNumber === "string" && phoneNumber.trim()) {
            const cleaned = normalizePhone(phoneNumber);
            if (cleaned.length < 7 || cleaned.length > 18) {
                res.status(400).json({ success: false, msg: "Please enter a valid phone number" });
                return;
            }
            identifierKey = `login_id:${cleaned}`;
            if (!checkRateLimit(identifierKey, 5, 60_000)) {
                res.status(429).json({ success: false, msg: "Too many login attempts. Please wait a minute." });
                return;
            }
            const l10 = getLast10Digits(cleaned);
            const phoneConditions: any[] = [{ phoneNumber: { $eq: cleaned } }];
            if (l10.length >= 10) {
                phoneConditions.push({ phoneNumber: { $regex: `${l10}$` } });
            }
            user = await User.findOne({ isDeleted: { $ne: true }, $or: phoneConditions });
        } else if (typeof email === "string" && email.trim()) {
            const normalizedEmail = email.trim().toLowerCase();
            // Also allow entering a phone number inside the email field as convenience
            if (!normalizedEmail.includes("@") && /^\+?[\d\s\-()]{7,18}$/.test(email.trim())) {
                const cleaned = normalizePhone(email);
                identifierKey = `login_id:${cleaned}`;
                if (!checkRateLimit(identifierKey, 5, 60_000)) {
                    res.status(429).json({ success: false, msg: "Too many login attempts. Please wait a minute." });
                    return;
                }
                const l10 = getLast10Digits(cleaned);
                const phoneConditions: any[] = [{ phoneNumber: { $eq: cleaned } }];
                if (l10.length >= 10) phoneConditions.push({ phoneNumber: { $regex: `${l10}$` } });
                user = await User.findOne({ isDeleted: { $ne: true }, $or: phoneConditions });
            } else {
                identifierKey = `login_id:${normalizedEmail}`;
                if (!checkRateLimit(identifierKey, 5, 60_000)) {
                    res.status(429).json({ success: false, msg: "Too many login attempts. Please wait a minute." });
                    return;
                }
                user = await User.findOne({ isDeleted: { $ne: true }, email: { $eq: normalizedEmail } });
            }
        } else {
            res.status(400).json({ success: false, msg: "Invalid Credentials" });
            return;
        }

        if (!user || user.isDeleted || !user.password) {
            // Timing-attack mitigation: perform dummy bcrypt compare
            await bcrypt.compare(password, "$2b$12$C6UzMDM.H6dfI/f/IKcEe.1sA4F7fI5h4Z6z7B8X9Y0W1V2U3T4S5");
            res.status(400).json({ success: false, msg: "Invalid Credentials" });
            return;
        }

        const isMatch = await bcrypt.compare(password, user.password);
        if (!isMatch) {
            res.status(400).json({ success: false, msg: "Invalid Credentials" });
            return;
        }

        // Generate token
        const token = generateToken(user);

        res.json({
            success: true,
            token,
        });

    } catch (error) {
        console.error("loginUser error:", error instanceof Error ? error.message : "Unknown error");
        res.status(500).json({ success: false, msg: "Server error during login" });
    }
};

export const googleAuth = async (req: Request, res: Response): Promise<void> => {
    try {
        const { idToken, accessToken, email: bodyEmail, name: bodyName, avatar: bodyAvatar, googleId: bodyGoogleId } = req.body ?? {};

        let email: string | undefined;
        let name: string | undefined;
        let avatar: string | undefined;
        let googleId: string | undefined;
        let verifiedByGoogle = false;

        const allowedAudiences = [
            process.env.GOOGLE_CLIENT_ID,
            process.env.GOOGLE_ANDROID_CLIENT_ID,
            process.env.GOOGLE_IOS_CLIENT_ID,
        ]
            .filter(Boolean)
            .flatMap((val) => String(val).split(",").map((s) => s.trim()))
            .filter(Boolean);

        // Require configured Google client IDs in production so third-party app tokens cannot be accepted
        if (allowedAudiences.length === 0 && process.env.NODE_ENV === "production") {
            res.status(503).json({ success: false, msg: "Google authentication is not configured on the server" });
            return;
        }

        // 1. Verify Google ID Token if supplied
        if (typeof idToken === "string" && idToken.trim()) {
            const gRes = await fetchWithTimeout(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken.trim())}`);
            if (!gRes.ok) {
                res.status(401).json({ success: false, msg: "Invalid or expired Google ID token" });
                return;
            }
            const gData: any = await gRes.json();
            if (gData.email_verified !== true && gData.email_verified !== "true") {
                res.status(401).json({ success: false, msg: "Google email is not verified" });
                return;
            }
            if (allowedAudiences.length > 0 && (!gData.aud || !allowedAudiences.includes(gData.aud))) {
                res.status(401).json({ success: false, msg: "Google token audience mismatch" });
                return;
            }
            email = gData.email;
            name = gData.name;
            avatar = gData.picture;
            googleId = gData.sub;
            verifiedByGoogle = true;
        }
        // 2. Otherwise verify Google OAuth Access Token if supplied
        else if (typeof accessToken === "string" && accessToken.trim()) {
            const trimmedAccess = accessToken.trim();
            if (allowedAudiences.length > 0) {
                const infoRes = await fetchWithTimeout(`https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(trimmedAccess)}`);
                if (!infoRes.ok) {
                    res.status(401).json({ success: false, msg: "Invalid or expired Google access token" });
                    return;
                }
                const infoData: any = await infoRes.json();
                const aud = infoData.aud || infoData.azp;
                if (!aud || !allowedAudiences.includes(aud)) {
                    res.status(401).json({ success: false, msg: "Google access token audience mismatch" });
                    return;
                }
            }
            const uRes = await fetchWithTimeout("https://www.googleapis.com/userinfo/v2/me", {
                headers: { Authorization: `Bearer ${trimmedAccess}` },
            });
            if (!uRes.ok) {
                res.status(401).json({ success: false, msg: "Invalid or expired Google access token" });
                return;
            }
            const uData: any = await uRes.json();
            if (uData.verified_email !== true && uData.verified_email !== "true") {
                res.status(401).json({ success: false, msg: "Google email is not verified" });
                return;
            }
            email = uData.email;
            name = uData.name;
            avatar = uData.picture;
            googleId = uData.id;
            verifiedByGoogle = true;
        }

        // 3. Only permit raw body fallback when explicitly opted in during development
        if (!verifiedByGoogle) {
            const allowDevFallback =
                process.env.ALLOW_DEV_GOOGLE_AUTH === "true" &&
                process.env.NODE_ENV === "development";
            if (!allowDevFallback) {
                res.status(401).json({ success: false, msg: "Verified Google token is required" });
                return;
            }
            email = bodyEmail;
            name = bodyName;
            avatar = bodyAvatar;
            googleId = bodyGoogleId;
        }

        if (typeof email !== "string" || !EMAIL_REGEX.test(email.trim().toLowerCase())) {
            res.status(400).json({ success: false, msg: "Valid email is required for Google authentication" });
            return;
        }

        const normalizedEmail = email.trim().toLowerCase();
        const trimmedName = typeof name === "string" && name.trim() ? name.trim().slice(0, 70) : "Google User";
        const safeAvatar = sanitizeAvatarUrl(avatar);
        const cleanGoogleId = typeof googleId === "string" && googleId.trim() ? googleId.trim() : undefined;

        // Check if user exists by googleId or email
        let user = await User.findOne({
            $or: [
                ...(cleanGoogleId ? [{ googleId: { $eq: cleanGoogleId } }] : []),
                { email: { $eq: normalizedEmail } }
            ]
        });

        if (user) {
            if (user.isDeleted) {
                res.status(401).json({ success: false, msg: "This account has been deleted" });
                return;
            }
            let updated = false;
            if (cleanGoogleId && !user.googleId) {
                user.googleId = cleanGoogleId;
                updated = true;
            }
            if (!user.avatar && safeAvatar) {
                user.avatar = safeAvatar;
                updated = true;
            }
            if (updated) {
                await user.save();
            }
        } else {
            user = new User({
                email: normalizedEmail,
                name: trimmedName,
                avatar: safeAvatar,
                googleId: cleanGoogleId,
                authProvider: "google",
                password: "",
            });
            await user.save();
        }

        const token = generateToken(user);

        res.json({
            success: true,
            token,
            user: {
                id: user._id.toString(),
                name: user.name,
                email: user.email,
                avatar: user.avatar,
                phoneNumber: user.phoneNumber,
            }
        });
    } catch (error: any) {
        console.error("googleAuth error:", error instanceof Error ? error.message : "Unknown error");
        if (error?.code === 11000) {
            res.status(400).json({ success: false, msg: "An account with this email or Google ID already exists" });
            return;
        }
        res.status(500).json({ success: false, msg: "Google authentication failed" });
    }
};

/**
 * Revokes all active JWTs for the current user by incrementing tokenVersion.
 * POST /auth/logout
 */
export const logoutUser = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const userId = req.userId;
        if (!userId) {
            res.status(401).json({ success: false, msg: "Unauthorized" });
            return;
        }

        const pushToken = typeof req.body?.pushToken === "string" ? req.body.pushToken.trim() : "";
        const update: Record<string, any> = { $inc: { tokenVersion: 1 } };
        if (pushToken) {
            update.$pull = { pushTokens: pushToken };
        }

        await User.findByIdAndUpdate(userId, update);
        disconnectUserSockets(userId);

        res.json({ success: true, msg: "Signed out successfully" });
    } catch {
        res.status(500).json({ success: false, msg: "Failed to sign out" });
    }
};

/**
 * Changes password for authenticated local-auth user and revokes previous JWTs.
 * POST /auth/change-password
 */
export const changePassword = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const userId = req.userId;
        if (!userId) {
            res.status(401).json({ success: false, msg: "Unauthorized" });
            return;
        }

        const { currentPassword, newPassword } = req.body ?? {};
        if (typeof currentPassword !== "string" || typeof newPassword !== "string") {
            res.status(400).json({ success: false, msg: "Current and new password are required" });
            return;
        }
        if (newPassword.length < 8 || newPassword.length > 128) {
            res.status(400).json({ success: false, msg: "New password must be between 8 and 128 characters" });
            return;
        }

        const user = await User.findById(userId);
        if (!user || user.isDeleted || !user.password) {
            res.status(400).json({ success: false, msg: "Password change unavailable for this account" });
            return;
        }

        const matched = await bcrypt.compare(currentPassword, user.password);
        if (!matched) {
            res.status(400).json({ success: false, msg: "Current password is incorrect" });
            return;
        }

        const salt = await bcrypt.genSalt(BCRYPT_ROUNDS);
        user.password = await bcrypt.hash(newPassword, salt);
        user.tokenVersion = (user.tokenVersion ?? 0) + 1;
        await user.save();

        disconnectUserSockets(userId);
        const token = generateToken(user);

        res.json({ success: true, msg: "Password updated successfully", token });
    } catch {
        res.status(500).json({ success: false, msg: "Failed to change password" });
    }
};

/**
 * Generates a cryptographically random, single-use, user-bound 15-minute password reset token.
 * POST /auth/password-reset/request
 */
export const requestPasswordReset = async (req: Request, res: Response): Promise<void> => {
    try {
        const rawEmail = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
        if (!rawEmail || !EMAIL_REGEX.test(rawEmail)) {
            res.status(400).json({ success: false, msg: "Valid email address is required" });
            return;
        }

        if (!checkRateLimit(`pw_reset_req:${rawEmail}`, 3, 60 * 60 * 1000)) {
            res.status(429).json({ success: false, msg: "Too many password reset requests. Try again later." });
            return;
        }

        const user = await User.findOne({ email: { $eq: rawEmail }, isDeleted: { $ne: true } })
            .select("_id email")
            .lean();

        if (user) {
            const rawToken = crypto.randomBytes(32).toString("hex");
            const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");
            await User.findByIdAndUpdate(user._id, {
                $set: {
                    passwordResetTokenHash: tokenHash,
                    passwordResetExpiresAt: new Date(Date.now() + RESET_TOKEN_TTL_MS),
                },
            });

            // Optional real email delivery via Resend API or configured webhook (never log/return rawToken)
            const resendKey = (process.env.RESEND_API_KEY || "").trim();
            const fromAddr = (process.env.EMAIL_FROM || "ByDrop <noreply@bydrop.app>").trim();
            const webhookUrl = (process.env.PASSWORD_RESET_WEBHOOK_URL || "").trim();
            if (resendKey) {
                await fetchWithTimeout("https://api.resend.com/emails", {
                    method: "POST",
                    headers: {
                        Authorization: `Bearer ${resendKey}`,
                        "Content-Type": "application/json",
                    },
                    body: JSON.stringify({
                        from: fromAddr,
                        to: [user.email],
                        subject: "Your ByDrop password reset code",
                        text: `Your single-use password reset token (valid for 15 minutes):\n\n${rawToken}\n\nIf you did not request this, you can safely ignore this email.`,
                    }),
                }).catch(() => {});
            } else if (webhookUrl && /^https:\/\//i.test(webhookUrl)) {
                await fetchWithTimeout(webhookUrl, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        email: user.email,
                        token: rawToken,
                        expiresInMinutes: 15,
                    }),
                }).catch(() => {});
            } else {
                console.warn("Password reset requested, but neither RESEND_API_KEY nor PASSWORD_RESET_WEBHOOK_URL is configured.");
            }
        }

        const deliveryConfigured = Boolean(
            (process.env.RESEND_API_KEY || "").trim() ||
            ((process.env.PASSWORD_RESET_WEBHOOK_URL || "").trim() && /^https:\/\//i.test(process.env.PASSWORD_RESET_WEBHOOK_URL!.trim()))
        );

        res.json({
            success: true,
            emailDeliveryConfigured: deliveryConfigured,
            msg: deliveryConfigured
                ? "If an account exists for that email, a password reset code has been sent."
                : "Password reset email delivery is not configured on this server. Please contact support.",
        });
    } catch {
        res.status(500).json({ success: false, msg: "Failed to process password reset request" });
    }
};

/**
 * Consumes a single-use user-bound password reset token, updates password, and revokes all prior JWTs.
 * POST /auth/password-reset/confirm
 */
export const confirmPasswordReset = async (req: Request, res: Response): Promise<void> => {
    try {
        const { email, token, newPassword } = req.body ?? {};
        const rawEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
        const rawToken = typeof token === "string" ? token.trim() : "";

        if (!rawEmail || !EMAIL_REGEX.test(rawEmail) || !/^[a-f0-9]{64}$/i.test(rawToken)) {
            res.status(400).json({ success: false, msg: "Invalid or expired reset token" });
            return;
        }
        if (typeof newPassword !== "string" || newPassword.length < 8 || newPassword.length > 128) {
            res.status(400).json({ success: false, msg: "New password must be between 8 and 128 characters" });
            return;
        }

        const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");
        const now = new Date();

        // Pre-hash password BEFORE consuming the reset token / revoking sessions so hash failures never lock out the user
        const salt = await bcrypt.genSalt(BCRYPT_ROUNDS);
        const hashedPassword = await bcrypt.hash(newPassword, salt);

        const user = await User.findOneAndUpdate(
            {
                email: { $eq: rawEmail },
                isDeleted: { $ne: true },
                passwordResetTokenHash: tokenHash,
                passwordResetExpiresAt: { $gt: now },
            },
            {
                $set: {
                    password: hashedPassword,
                    passwordResetTokenHash: null,
                    passwordResetExpiresAt: null,
                },
                $inc: { tokenVersion: 1 },
            },
            { new: true }
        );

        if (!user) {
            res.status(400).json({ success: false, msg: "Invalid or expired reset token" });
            return;
        }

        disconnectUserSockets(user._id.toString());
        res.json({ success: true, msg: "Password has been reset successfully" });
    } catch {
        res.status(500).json({ success: false, msg: "Failed to reset password" });
    }
};

/**
 * Permanently deletes/anonymizes the authenticated user's account, wipes PII, and revokes all tokens.
 * DELETE /api/users/me
 */
export const deleteMyAccount = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const userId = req.userId;
        if (!userId) {
            res.status(401).json({ success: false, msg: "Unauthorized" });
            return;
        }

        const updated = await User.findByIdAndUpdate(
            userId,
            {
                $set: {
                    isDeleted: true,
                    deletedAt: new Date(),
                    name: "Deleted User",
                    avatar: "",
                    password: "",
                    isOnline: false,
                    lastSeen: null,
                    pushTokens: [],
                    blockedUsers: [],
                    recentSearches: [],
                    appPreferences: {},
                    customStatus: { emoji: "", text: "", updatedAt: null },
                    e2eePublicKey: "",
                    e2eeKeyFingerprint: "",
                    e2eeKeyBackup: null,
                    passwordResetTokenHash: null,
                    passwordResetExpiresAt: null,
                },
                $unset: {
                    email: "",
                    phoneNumber: "",
                    googleId: "",
                },
                $inc: { tokenVersion: 1 },
            },
            { new: true }
        ).select("_id isDeleted");

        if (!updated) {
            res.status(404).json({ success: false, msg: "User not found" });
            return;
        }

        const cleanupResults = await Promise.allSettled([
            SavedMessage.deleteMany({ userId }),
            ScheduledMessage.deleteMany({ senderId: userId }),
            Story.deleteMany({ userId }),
            Story.updateMany(
                {},
                {
                    $pull: {
                        viewers: { userId },
                        reactions: { userId },
                    },
                }
            ),
            User.updateMany(
                {},
                {
                    $pull: {
                        blockedUsers: userId,
                        "privacy.storyHiddenFrom": userId,
                    },
                }
            ),
            Conversation.updateMany(
                { participants: userId, type: "group" },
                {
                    $pull: {
                        participants: userId,
                        admins: userId,
                        pinnedBy: userId,
                        archivedBy: userId,
                        mutedBy: { userId },
                        unreadCounts: { userId },
                        encryptedKeys: { userId },
                    },
                }
            ),
            Conversation.updateMany(
                { participants: userId, type: "direct" },
                {
                    $addToSet: { deletedFor: userId },
                    $pull: { unreadCounts: { userId } },
                }
            ),
        ]);

        // Reassign group createdBy / promote a new admin if the deleted user was creator or sole admin
        try {
            const orphanedGroups = await Conversation.find({
                type: "group",
                $or: [
                    { createdBy: userId },
                    { admins: { $size: 0 }, participants: { $ne: [] } },
                ],
            }).select("_id createdBy admins participants");
            for (const grp of orphanedGroups) {
                if (!grp.participants?.length) continue;
                const replacement = grp.admins?.[0] || grp.participants[0];
                const patch: Record<string, any> = {};
                if (grp.createdBy?.toString() === userId) patch.createdBy = replacement;
                if (!grp.admins?.length) patch.admins = [replacement];
                if (Object.keys(patch).length > 0) {
                    await Conversation.findByIdAndUpdate(grp._id, { $set: patch });
                }
            }
        } catch {
            // Non-fatal follow-up cleanup
        }

        const failedCleanups = cleanupResults.filter((r) => r.status === "rejected").length;
        if (failedCleanups > 0) {
            console.warn(`deleteMyAccount: ${failedCleanups} cleanup operations failed`);
        }

        disconnectUserSockets(userId);
        res.json({ success: true, msg: "Account permanently deleted" });
    } catch {
        res.status(500).json({ success: false, msg: "Failed to delete account" });
    }
};
