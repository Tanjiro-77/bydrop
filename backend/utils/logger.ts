import crypto from "crypto";

const SENSITIVE_PATTERNS: Array<[RegExp, string]> = [
    [/mongodb(?:\+srv)?:\/\/[^\s"']+/gi, "[REDACTED_MONGO_URI]"],
    [/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, "Bearer [REDACTED]"],
    [/eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, "[REDACTED_JWT]"],
    [/([?&](?:api_key|key|token|secret|password|q)=)[^&\s]+/gi, "$1[REDACTED]"],
    [/("?(?:password|secret|token|jwt|apiKey|api_key|secretKey|authorization)"?\s*[:=]\s*)"[^"]*"/gi, '$1"[REDACTED]"'],
    [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[REDACTED_EMAIL]"],
    [/(?<!\w)\+?\d[\d\s\-()]{8,16}\d(?!\w)/g, "[REDACTED_PHONE]"],
];

export function scrubPii(input: unknown): string {
    const raw =
        input instanceof Error
            ? input.message
            : typeof input === "string"
            ? input
            : String(input ?? "");
    let scrubbed = raw;
    for (const [pattern, replacement] of SENSITIVE_PATTERNS) {
        scrubbed = scrubbed.replace(pattern, replacement);
    }
    return scrubbed.slice(0, 500);
}

export function createCorrelationId(): string {
    return crypto.randomUUID().slice(0, 12);
}

export function safeLogError(context: string, err: unknown, correlationId?: string): void {
    const prefix = correlationId ? `[${correlationId}] ${context}` : context;
    console.error(prefix, scrubPii(err));
}
