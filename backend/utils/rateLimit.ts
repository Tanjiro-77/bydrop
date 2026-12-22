type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();
let lastEviction = Date.now();
const EVICTION_INTERVAL_MS = 60_000; // 1 minute
const MAX_BUCKETS = 10_000;

function pruneExpiredBuckets(now: number) {
    for (const [key, bucket] of buckets.entries()) {
        if (bucket.resetAt < now) {
            buckets.delete(key);
        }
    }
    if (buckets.size > MAX_BUCKETS) {
        let toRemove = buckets.size - MAX_BUCKETS;
        for (const key of buckets.keys()) {
            if (toRemove <= 0) break;
            buckets.delete(key);
            toRemove -= 1;
        }
    }
}

export function checkRateLimit(key: string, max: number, windowMs: number): boolean {
    const now = Date.now();

    // Periodic cleanup to prevent unbounded memory growth
    if (now - lastEviction > EVICTION_INTERVAL_MS) {
        pruneExpiredBuckets(now);
        lastEviction = now;
    }

    const existing = buckets.get(key);
    if (!existing || existing.resetAt < now) {
        if (buckets.size >= MAX_BUCKETS) {
            pruneExpiredBuckets(now);
            lastEviction = now;
        }
        buckets.set(key, { count: 1, resetAt: now + windowMs });
        return true;
    }
    if (existing.count >= max) return false;
    existing.count += 1;
    return true;
}

export function assertRateLimit(key: string, max: number, windowMs: number) {
    if (!checkRateLimit(key, max, windowMs)) {
        throw new Error("Too many requests. Please slow down.");
    }
}

export function clearRateLimitsForTesting() {
    buckets.clear();
}

