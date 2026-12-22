import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import mongoose, { isValidObjectId } from "mongoose";
import User from "../modals/User";

export interface AuthRequest extends Request {
    userId?: string;
    user?: { id: string; name: string; email: string; avatar?: string; tokenVersion?: number };
}

export type VerifiedTokenUser = {
    id: string;
    name: string;
    email: string;
    avatar?: string;
    tokenVersion?: number;
};

/** Extract and verify a Bearer JWT user payload with strict HS256 and expiration enforcement. */
export function extractBearerUser(authHeader?: string):
    | { ok: true; user: VerifiedTokenUser; tokenVersion: number }
    | { ok: false; status: 401 | 500; msg: string } {
    const token = authHeader?.startsWith("Bearer ") ? authHeader.slice(7).trim() : undefined;
    if (!token) {
        return { ok: false, status: 401, msg: "Unauthorized" };
    }

    const secret = process.env.JWT_SECRET;
    if (!secret) {
        console.error("JWT_SECRET environment variable is not defined");
        return { ok: false, status: 500, msg: "Server authentication configuration error" };
    }

    try {
        const decoded = jwt.verify(token, secret, {
            algorithms: ["HS256"],
        }) as {
            tokenVersion?: number;
            user?: Partial<VerifiedTokenUser>;
        };

        if (!decoded || typeof decoded !== "object" || !decoded.user?.id) {
            return { ok: false, status: 401, msg: "Invalid token payload" };
        }

        const tokenVersion =
            typeof decoded.tokenVersion === "number"
                ? decoded.tokenVersion
                : typeof decoded.user.tokenVersion === "number"
                ? decoded.user.tokenVersion
                : 0;

        return { ok: true, user: decoded.user as VerifiedTokenUser, tokenVersion };
    } catch {
        return { ok: false, status: 401, msg: "Invalid or expired token" };
    }
}

export async function verifyUserSessionActive(
    userId: string,
    tokenVersion: number
): Promise<{ ok: true } | { ok: false; status: 401 | 503; msg: string }> {
    if (mongoose.connection.readyState !== 1) {
        return { ok: false, status: 503, msg: "Authentication service temporarily unavailable" };
    }
    if (!isValidObjectId(userId)) {
        return { ok: false, status: 401, msg: "Unauthorized" };
    }
    const dbUser = await User.findById(userId)
        .select("tokenVersion isDeleted")
        .lean();
    if (!dbUser || (dbUser as any).isDeleted) {
        return { ok: false, status: 401, msg: "Account unavailable" };
    }
    const currentVersion = typeof (dbUser as any).tokenVersion === "number" ? (dbUser as any).tokenVersion : 0;
    if (currentVersion !== tokenVersion) {
        return { ok: false, status: 401, msg: "Session revoked. Please sign in again." };
    }
    return { ok: true };
}

export async function authMiddleware(req: AuthRequest, res: Response, next: NextFunction) {
    const result = extractBearerUser(req.headers.authorization);
    if (!result.ok) {
        res.status(result.status).json({ success: false, msg: result.msg });
        return;
    }

    try {
        const sessionCheck = await verifyUserSessionActive(result.user.id, result.tokenVersion);
        if (!sessionCheck.ok) {
            res.status(sessionCheck.status).json({ success: false, msg: sessionCheck.msg });
            return;
        }
    } catch {
        res.status(500).json({ success: false, msg: "Authentication verification error" });
        return;
    }

    req.user = result.user;
    req.userId = result.user.id;
    next();
}
