const PLACEHOLDER_PATTERNS = [
    /^your_/i,
    /placeholder/i,
    /changeme/i,
    /^example/i,
    /^replace_me/i,
    /^todo/i,
    /^bydrop_secret/i,
    /^bubbly_secret/i,
    /^secret$/i,
    /^password$/i,
    /^123456/,
];

export function isWeakOrPlaceholderSecret(value?: string, minLength = 32): boolean {
    const trimmed = (value || "").trim();
    if (!trimmed || trimmed.length < minLength) {
        return true;
    }
    if (PLACEHOLDER_PATTERNS.some((re) => re.test(trimmed))) {
        return true;
    }
    // Reject low-entropy repeated character strings (e.g. "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")
    if (new Set(trimmed).size < 8) {
        return true;
    }
    return false;
}

export function isPlaceholderValue(value?: string): boolean {
    const trimmed = (value || "").trim();
    if (!trimmed) return false;
    return PLACEHOLDER_PATTERNS.some((re) => re.test(trimmed));
}

export function getMongoUri(env: NodeJS.ProcessEnv = process.env): string {
    return (env.MONGODB_URI || env.MONGO_URI || "").trim();
}

export function getAllowedOrigins(env: NodeJS.ProcessEnv = process.env): string[] {
    const raw = (env.ALLOWED_ORIGINS || "").trim();
    if (!raw) return [];
    const isProd = env.NODE_ENV === "production";
    return raw
        .split(",")
        .map((origin) => origin.trim().replace(/\/+$/, ""))
        .filter((origin) => {
            if (!origin) return false;
            if (isProd && origin !== "*" && !/^https:\/\//i.test(origin)) {
                return false;
            }
            return true;
        });
}

/**
 * Validates critical environment variables on startup.
 * Fails fast in production when required secrets or transport configs are missing or weak.
 */
export function validateStartupEnv(env: NodeJS.ProcessEnv = process.env): void {
    const isProd = env.NODE_ENV === "production";
    const errors: string[] = [];

    const mongoUri = getMongoUri(env);
    if (!mongoUri || isPlaceholderValue(mongoUri)) {
        errors.push("MONGODB_URI / MONGO_URI must be set to a valid MongoDB connection string.");
    } else if (isProd) {
        if (/localhost|127\.0\.0\.1/i.test(mongoUri)) {
            errors.push("MONGODB_URI / MONGO_URI must not point to localhost in production.");
        }
        const hasTls =
            mongoUri.startsWith("mongodb+srv://") ||
            /[?&](tls|ssl)=true/i.test(mongoUri);
        if (!hasTls) {
            errors.push("MONGODB_URI / MONGO_URI must enable TLS in production (mongodb+srv:// or tls=true).");
        }
    }

    const jwtSecret = (env.JWT_SECRET || "").trim();
    if (!jwtSecret) {
        errors.push("JWT_SECRET is required.");
    } else if (isProd && isWeakOrPlaceholderSecret(jwtSecret, 32)) {
        errors.push("JWT_SECRET must be a strong, non-placeholder secret of at least 32 characters in production.");
    }

    if (isProd) {
        const origins = getAllowedOrigins(env);
        if (origins.length === 0 || origins.includes("*")) {
            errors.push("ALLOWED_ORIGINS must be an explicit origin allowlist (wildcard '*' is forbidden in production).");
        }

        const secretEnvKeys = [
            "AGORA_APP_CERTIFICATE",
            "CLOUDINARY_API_SECRET",
            "GIPHY_API_KEY",
            "GEMINI_API_KEY",
            "GROQ_API_KEY",
            "OPENAI_API_KEY",
            "DEEPGRAM_API_KEY",
            "GOOGLE_CLIENT_ID",
            "GOOGLE_ANDROID_CLIENT_ID",
            "GOOGLE_IOS_CLIENT_ID",
        ];
        for (const key of secretEnvKeys) {
            if (isPlaceholderValue(env[key])) {
                errors.push(`${key} is set to a placeholder value in production.`);
            }
        }
    }

    if (errors.length > 0) {
        throw new Error(`Startup environment validation failed:\n - ${errors.join("\n - ")}`);
    }
}
