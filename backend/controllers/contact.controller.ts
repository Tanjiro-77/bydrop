import { Response } from "express";
import { AuthRequest } from "../middleware/auth";
import User from "../modals/User";
import { generateToken } from "../utils/token";
import { sanitizeLastSeen } from "../utils/permissions";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Normalizes phone numbers by stripping whitespace, dashes, brackets, etc.
 * Preserves leading '+' for international numbers.
 */
export const normalizePhone = (raw: string): string => {
    if (!raw || typeof raw !== "string") return "";
    const trimmed = raw.trim();
    const hasPlus = trimmed.startsWith("+");
    const digits = trimmed.replace(/\D/g, "");
    if (!digits) return "";
    return hasPlus ? `+${digits}` : digits;
};

/**
 * Extracts the last 10 digits of a phone number for regional/national matching
 * (e.g. +91 98765 43210 vs 9876543210).
 */
export const getLast10Digits = (phone: string): string => {
    const digitsOnly = phone.replace(/\D/g, "");
    return digitsOnly.length >= 10 ? digitsOnly.slice(-10) : digitsOnly;
};

/**
 * Sync phone contacts against registered Bydrop users.
 * POST /api/contacts/sync
 */
export const syncContacts = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const { phoneNumbers } = req.body;

        if (!Array.isArray(phoneNumbers)) {
            res.status(400).json({ success: false, msg: "phoneNumbers must be an array of strings" });
            return;
        }

        // Limit maximum batch size to prevent abuse
        const rawList = phoneNumbers.slice(0, 1500);

        // Normalize all phone numbers and collect their last 10 digits
        const cleanedSet = new Set<string>();
        const last10Set = new Set<string>();

        for (const num of rawList) {
            if (typeof num === "string") {
                const cleaned = normalizePhone(num);
                if (cleaned.length >= 7) {
                    cleanedSet.add(cleaned);
                    const l10 = getLast10Digits(cleaned);
                    if (l10.length >= 10) {
                        last10Set.add(l10);
                    }
                }
            }
        }

        if (cleanedSet.size === 0) {
            res.json({
                success: true,
                matchedContacts: [],
                totalMatched: 0,
            });
            return;
        }

        const cleanedArray = Array.from(cleanedSet);
        const last10Array = Array.from(last10Set);

        // Build regex array for last 10 digits matching to handle country code differences
        const regexConditions = last10Array.map(l10 => ({
            phoneNumber: { $regex: `${l10}$` }
        }));

        const me = req.userId
            ? await User.findById(req.userId).select("blockedUsers").lean()
            : null;
        const myBlockedSet = new Set((me?.blockedUsers || []).map((id: any) => id.toString()));

        // Find matching registered non-deleted users (excluding the requester & blocked pairs)
        const matchedUsers = await User.find({
            _id: { $ne: req.userId },
            isDeleted: { $ne: true },
            $or: [
                { phoneNumber: { $in: cleanedArray } },
                ...regexConditions,
            ],
        })
        .select("_id name avatar phoneNumber blockedUsers isOnline lastSeen privacy")
        .lean();

        const visibleUsers = matchedUsers.filter((u: any) => {
            const uid = u._id.toString();
            if (myBlockedSet.has(uid)) return false;
            return !(u.blockedUsers || []).some((id: any) => id.toString() === String(req.userId));
        });

        const formatted = visibleUsers.map((u: any) => {
            const presence = sanitizeLastSeen(String(req.userId || ""), u, true);
            return {
                id: u._id.toString(),
                _id: u._id.toString(),
                name: u.name,
                avatar: u.avatar || null,
                phoneNumber: u.phoneNumber,
                isOnline: presence.isOnline,
                lastSeen: presence.lastSeen,
            };
        });

        res.json({
            success: true,
            matchedContacts: formatted,
            totalMatched: formatted.length,
        });
    } catch (error) {
        console.error("syncContacts error:", error instanceof Error ? error.message : error);
        res.status(500).json({ success: false, msg: "Failed to sync contacts" });
    }
};

/**
 * Update user phone number (and optional missing email).
 * PUT /api/user/phone
 */
export const updatePhoneNumber = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const { phoneNumber, email } = req.body ?? {};

        if (typeof phoneNumber !== "string") {
            res.status(400).json({ success: false, msg: "Please provide a valid phone number" });
            return;
        }

        const cleaned = normalizePhone(phoneNumber);
        if (cleaned.length < 7 || cleaned.length > 18) {
            res.status(400).json({ success: false, msg: "Phone number must be between 7 and 18 digits" });
            return;
        }

        const hasEmailUpdate = typeof email === "string" && email.trim().length > 0;
        const normalizedEmail = hasEmailUpdate ? email.trim().toLowerCase() : undefined;
        if (normalizedEmail && !EMAIL_REGEX.test(normalizedEmail)) {
            res.status(400).json({ success: false, msg: "Please enter a valid email address" });
            return;
        }

        const l10 = getLast10Digits(cleaned);
        const phoneConditions: any[] = [{ phoneNumber: { $eq: cleaned } }];
        if (l10.length >= 10) {
            phoneConditions.push({ phoneNumber: { $regex: `${l10}$` } });
        }

        // Check if phone number (or last-10-digits match) is already taken by another user
        const existingPhone = await User.findOne({
            _id: { $ne: req.userId },
            $or: phoneConditions,
        });

        if (existingPhone) {
            res.status(400).json({ success: false, msg: "This phone number is already linked to another Bydrop account" });
            return;
        }

        const currentUserDoc = await User.findById(req.userId).select("email").lean();
        if (!currentUserDoc) {
            res.status(404).json({ success: false, msg: "User not found" });
            return;
        }

        const updateFields: Record<string, any> = { phoneNumber: cleaned };
        // Only allow setting email if the account currently has no email (prevent unverified email takeover/overwrite)
        if (normalizedEmail && !currentUserDoc.email) {
            const existingEmail = await User.findOne({
                _id: { $ne: req.userId },
                email: { $eq: normalizedEmail },
            });
            if (existingEmail) {
                res.status(400).json({ success: false, msg: "This email address is already linked to another Bydrop account" });
                return;
            }
            updateFields.email = normalizedEmail;
        } else if (normalizedEmail && currentUserDoc.email && currentUserDoc.email.toLowerCase() !== normalizedEmail) {
            res.status(400).json({ success: false, msg: "Email address cannot be overwritten here" });
            return;
        }

        const user = await User.findByIdAndUpdate(
            req.userId,
            updateFields,
            { new: true }
        ).select("_id name email avatar phoneNumber customStatus theme tokenVersion isModerator bio");

        if (!user) {
            res.status(404).json({ success: false, msg: "User not found" });
            return;
        }

        const token = generateToken(user);

        res.json({
            success: true,
            msg: "Contact details updated successfully",
            phoneNumber: user.phoneNumber,
            email: user.email,
            token,
            user,
        });
    } catch (error: any) {
        console.error("updatePhoneNumber error:", error instanceof Error ? error.message : error);
        if (error?.code === 11000) {
            res.status(400).json({ success: false, msg: "This phone number or email is already linked to another Bydrop account" });
            return;
        }
        res.status(500).json({ success: false, msg: "Failed to update phone number" });
    }
};

/**
 * Find a registered Bydrop user by exact phone number (WhatsApp-style direct lookup).
 * POST /api/contacts/find
 */
export const findUserByPhone = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const { phoneNumber } = req.body ?? {};
        if (typeof phoneNumber !== "string" || !phoneNumber.trim()) {
            res.status(400).json({ success: false, msg: "Phone number is required" });
            return;
        }

        const cleaned = normalizePhone(phoneNumber);
        if (cleaned.length < 7 || cleaned.length > 18) {
            res.status(400).json({ success: false, msg: "Enter a valid phone number (7-18 digits)" });
            return;
        }

        const l10 = getLast10Digits(cleaned);
        const conditions: any[] = [{ phoneNumber: { $eq: cleaned } }];
        if (l10.length >= 10) {
            conditions.push({ phoneNumber: { $regex: `${l10}$` } });
        }

        const [me, user] = await Promise.all([
            req.userId ? User.findById(req.userId).select("blockedUsers").lean() : Promise.resolve(null),
            User.findOne({
                _id: { $ne: req.userId },
                isDeleted: { $ne: true },
                $or: conditions,
            })
                .select("_id name avatar phoneNumber blockedUsers isOnline lastSeen privacy")
                .lean(),
        ]);

        const isBlocked = Boolean(
            user &&
            req.userId &&
            (
                (me?.blockedUsers || []).some((id: any) => id.toString() === user._id.toString()) ||
                ((user as any).blockedUsers || []).some((id: any) => id.toString() === String(req.userId))
            )
        );

        if (!user || isBlocked) {
            res.status(404).json({ success: false, msg: "No Bydrop account found with this phone number" });
            return;
        }

        const presence = sanitizeLastSeen(String(req.userId || ""), user, false);
        res.json({
            success: true,
            user: {
                id: user._id.toString(),
                _id: user._id.toString(),
                name: user.name,
                avatar: user.avatar || null,
                phoneNumber: user.phoneNumber,
                isOnline: presence.isOnline,
                lastSeen: presence.lastSeen,
            },
        });
    } catch (error) {
        console.error("findUserByPhone error:", error instanceof Error ? error.message : error);
        res.status(500).json({ success: false, msg: "Failed to look up phone number" });
    }
};
