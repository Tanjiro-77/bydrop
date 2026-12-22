import { Response, NextFunction } from "express";
import { AuthRequest, extractBearerUser, verifyUserSessionActive } from "./auth";

/**
 * Optional authentication middleware:
 * If a valid, active JWT is provided, extracts and sets req.user and req.userId.
 * If not provided, invalid, revoked, or unavailable, proceeds unauthenticated so crash reports can still be submitted.
 */
export async function optionalAuthMiddleware(req: AuthRequest, res: Response, next: NextFunction) {
    const result = extractBearerUser(req.headers.authorization);
    if (result.ok) {
        try {
            const sessionCheck = await verifyUserSessionActive(result.user.id, result.tokenVersion);
            if (sessionCheck.ok) {
                req.user = result.user;
                req.userId = result.user.id;
            }
        } catch {
            // Proceed unauthenticated if session lookup fails
        }
    }
    next();
}
