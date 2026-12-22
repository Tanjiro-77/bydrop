import { Request, Response } from "express";

const GIPHY_API_BASE = "https://api.giphy.com/v1/gifs";

interface CacheEntry {
    data: any;
    expiry: number;
}

const cache = new Map<string, CacheEntry>();
const CACHE_TTL = 5 * 60 * 1000; // 5 minutes
const MAX_CACHE_ENTRIES = 500;

const getFromCache = (key: string) => {
    const entry = cache.get(key);
    if (entry && entry.expiry > Date.now()) {
        // Refresh key position for LRU behavior
        cache.delete(key);
        cache.set(key, entry);
        return entry.data;
    }
    if (entry) cache.delete(key);
    return null;
};

const setInCache = (key: string, data: any) => {
    if (cache.has(key)) cache.delete(key);
    if (cache.size >= MAX_CACHE_ENTRIES) {
        const firstKey = cache.keys().next().value;
        if (firstKey) cache.delete(firstKey);
    }
    cache.set(key, {
        data,
        expiry: Date.now() + CACHE_TTL,
    });
};

const fetchWithTimeout = async (url: string, timeoutMs = 8000): Promise<globalThis.Response> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        return await fetch(url, { signal: controller.signal });
    } finally {
        clearTimeout(timer);
    }
};

/**
 * Get trending GIFs from GIPHY
 * GET /api/giphy/trending
 */
export const getTrendingGifs = async (req: Request, res: Response): Promise<void> => {
    try {
        const apiKey = process.env.GIPHY_API_KEY;
        const rating = process.env.GIPHY_RATING || "pg-13";

        if (!apiKey) {
            console.warn("GIPHY_API_KEY is not defined in environment variables");
            res.status(503).json({
                success: false,
                msg: "GIPHY service is currently unavailable. Please try again later."
            });
            return;
        }

        const rawLimit = typeof req.query.limit === "string" ? parseInt(req.query.limit, 10) : 20;
        const rawOffset = typeof req.query.offset === "string" ? parseInt(req.query.offset, 10) : 0;
        const limit = Math.max(1, Math.min(Number.isFinite(rawLimit) ? rawLimit : 20, 50));
        const offset = Math.max(0, Math.min(Number.isFinite(rawOffset) ? rawOffset : 0, 4999));

        const cacheKey = `trending_${rating}_${limit}_${offset}`;
        const cachedData = getFromCache(cacheKey);
        if (cachedData) {
            res.json({ ...cachedData, success: true });
            return;
        }

        const url = new URL(`${GIPHY_API_BASE}/trending`);
        url.searchParams.append("api_key", apiKey);
        url.searchParams.append("limit", limit.toString());
        url.searchParams.append("offset", offset.toString());
        url.searchParams.append("rating", rating);
        url.searchParams.append("bundle", "messaging_non_clips");

        const response = await fetchWithTimeout(url.toString());

        if (!response.ok) {
            if (response.status === 401 || response.status === 403) {
                console.error("GIPHY API Key is invalid or rate limited");
                res.status(503).json({ success: false, msg: "GIPHY service configuration error" });
                return;
            }
            throw new Error(`GIPHY API responded with status ${response.status}`);
        }

        const data = await response.json();
        setInCache(cacheKey, data);
        res.json({ ...data, success: true });
    } catch (error) {
        console.error("getTrendingGifs error:", error instanceof Error ? error.message.replace(/api_key=[^&\s]+/gi, "api_key=[REDACTED]") : "Request failed");
        res.status(500).json({ success: false, msg: "Failed to fetch trending GIFs" });
    }
};

/**
 * Search GIFs from GIPHY
 * GET /api/giphy/search?q=query
 */
export const searchGifs = async (req: Request, res: Response): Promise<void> => {
    try {
        const apiKey = process.env.GIPHY_API_KEY;
        const rating = process.env.GIPHY_RATING || "pg-13";

        if (!apiKey) {
            console.warn("GIPHY_API_KEY is not defined in environment variables");
            res.status(503).json({
                success: false,
                msg: "GIPHY service is currently unavailable. Please try again later."
            });
            return;
        }

        const query = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 100) : "";
        if (!query) {
            res.status(400).json({ success: false, msg: "Search query is required" });
            return;
        }

        const rawLimit = typeof req.query.limit === "string" ? parseInt(req.query.limit, 10) : 20;
        const rawOffset = typeof req.query.offset === "string" ? parseInt(req.query.offset, 10) : 0;
        const limit = Math.max(1, Math.min(Number.isFinite(rawLimit) ? rawLimit : 20, 50));
        const offset = Math.max(0, Math.min(Number.isFinite(rawOffset) ? rawOffset : 0, 4999));
        const rawCountry = typeof req.query.country_code === "string" ? req.query.country_code.trim().toUpperCase() : "";
        const countryCode = /^[A-Z]{2}$/.test(rawCountry) ? rawCountry : "";

        const cacheKey = `search_${rating}_${query.toLowerCase()}_${limit}_${offset}_${countryCode}`;
        const cachedData = getFromCache(cacheKey);
        if (cachedData) {
            res.json({ ...cachedData, success: true });
            return;
        }

        const url = new URL(`${GIPHY_API_BASE}/search`);
        url.searchParams.append("api_key", apiKey);
        url.searchParams.append("q", query);
        url.searchParams.append("limit", limit.toString());
        url.searchParams.append("offset", offset.toString());
        url.searchParams.append("rating", rating);
        url.searchParams.append("bundle", "messaging_non_clips");
        if (countryCode) {
            url.searchParams.append("country_code", countryCode);
        }

        const response = await fetchWithTimeout(url.toString());

        if (!response.ok) {
            if (response.status === 401 || response.status === 403) {
                console.error("GIPHY API Key is invalid or rate limited");
                res.status(503).json({ success: false, msg: "GIPHY service configuration error" });
                return;
            }
            throw new Error(`GIPHY API responded with status ${response.status}`);
        }

        const data = await response.json();
        setInCache(cacheKey, data);
        res.json({ ...data, success: true });
    } catch (error) {
        console.error("searchGifs error:", error instanceof Error ? error.message.replace(/api_key=[^&\s]+/gi, "api_key=[REDACTED]").replace(/q=[^&\s]+/gi, "q=[REDACTED]") : "Request failed");
        res.status(500).json({ success: false, msg: "Failed to search GIFs" });
    }
};
