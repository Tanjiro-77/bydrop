import { Request, Response, NextFunction } from "express";

const DANGEROUS_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const MAX_DEPTH = 12;

/**
 * Recursively detects MongoDB operator keys (`$...`) and prototype-pollution keys.
 */
export function hasDangerousKeys(value: unknown, depth = 0): boolean {
    if (value === null || typeof value !== "object") {
        return false;
    }
    if (depth > MAX_DEPTH) {
        // Fail closed on overly deep payloads to prevent nested operator bypass
        return true;
    }
    if (Array.isArray(value)) {
        return value.some((item) => hasDangerousKeys(item, depth + 1));
    }
    for (const key of Object.keys(value as Record<string, unknown>)) {
        if (key.startsWith("$") || /\[\$/.test(key) || DANGEROUS_KEYS.has(key)) {
            return true;
        }
        if (hasDangerousKeys((value as Record<string, unknown>)[key], depth + 1)) {
            return true;
        }
    }
    return false;
}

/**
 * Recursively strips MongoDB operator keys (`$...`) and prototype-pollution keys.
 */
export function sanitizePlainObject<T>(value: T, depth = 0): T {
    if (depth > MAX_DEPTH || value === null || typeof value !== "object") {
        return value;
    }
    if (Array.isArray(value)) {
        return value.map((item) => sanitizePlainObject(item, depth + 1)) as unknown as T;
    }
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>)) {
        if (key.startsWith("$") || /\[\$/.test(key) || DANGEROUS_KEYS.has(key)) {
            continue;
        }
        out[key] = sanitizePlainObject((value as Record<string, unknown>)[key], depth + 1);
    }
    return out as T;
}

/**
 * Express middleware blocking NoSQL operator injection and prototype pollution in body, query, and params.
 */
export function rejectNoSqlInjectionMiddleware(req: Request, res: Response, next: NextFunction): void {
    if (
        hasDangerousKeys(req.body) ||
        hasDangerousKeys(req.query) ||
        hasDangerousKeys(req.params)
    ) {
        res.status(400).json({
            success: false,
            msg: "Invalid input parameters",
        });
        return;
    }
    next();
}

export function stripHtmlTags(raw: unknown, maxLength = 2000): string {
    if (typeof raw !== "string") return "";
    return raw
        .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, "")
        .replace(/<[^>]*>/g, "")
        .trim()
        .slice(0, maxLength);
}

export function escapeHtml(raw: string): string {
    return raw
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

/**
 * Restricts non-E2EE GIF URLs strictly to HTTPS *.giphy.com hosts.
 */
export function isAllowedGiphyUrl(rawUrl: string): boolean {
    try {
        const parsed = new URL((rawUrl || "").trim());
        if (parsed.protocol !== "https:") return false;
        const host = parsed.hostname.toLowerCase();
        return host === "giphy.com" || host.endsWith(".giphy.com");
    } catch {
        return false;
    }
}

export function isAllowedHttpsUrl(rawUrl: string): boolean {
    try {
        const parsed = new URL((rawUrl || "").trim());
        return parsed.protocol === "https:";
    } catch {
        return false;
    }
}

export function isAllowedCloudinaryUrl(rawUrl: string): boolean {
    try {
        const parsed = new URL((rawUrl || "").trim());
        if (parsed.protocol !== "https:") return false;
        const host = parsed.hostname.toLowerCase();
        return host === "res.cloudinary.com" || host.endsWith(".cloudinary.com");
    } catch {
        return false;
    }
}
