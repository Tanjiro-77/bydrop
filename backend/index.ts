import dotenv from "dotenv";
import path from "path";
dotenv.config();
dotenv.config({ path: path.resolve(__dirname, ".env") });

import express from "express";
import http from "http";
import cors from "cors";
import dns from "dns";
import { validateStartupEnv, getAllowedOrigins } from "./config/env";
import { rejectNoSqlInjectionMiddleware } from "./utils/sanitize";
import { createCorrelationId, safeLogError } from "./utils/logger";
import connectDB from "./config/db";
import authRoutes from "./routes/auth.routes";
import appRoutes from "./routes/app.routes";
import errorReportRoutes from "./routes/errorReport.routes";
import { intializeSocket } from "./socket/socket";
import { startScheduledMessageWorker, stopScheduledMessageWorker } from "./services/scheduledWorker";

// Only override DNS servers if explicitly configured, preserving VPC/internal DNS by default
if (process.env.SET_PUBLIC_DNS === "true") {
    dns.setServers(["8.8.8.8", "1.1.1.1"]);
}

const app = express();
app.disable("x-powered-by");

// Trust the first proxy hop so rate-limiter reads the real client IP from X-Forwarded-For
app.set("trust proxy", 1);

// Security headers (Helmet-equivalent strict baseline)
app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    res.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'; base-uri 'none'");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    next();
});

app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ limit: "10mb", extended: true }));
app.use(rejectNoSqlInjectionMiddleware);

const configuredOrigins = getAllowedOrigins();
const isProd = process.env.NODE_ENV === "production";

app.use(cors({
    origin: (origin, callback) => {
        // Native mobile apps (React Native / Expo) typically omit the Origin header
        if (!origin) {
            callback(null, true);
            return;
        }
        if (configuredOrigins.length > 0 && !configuredOrigins.includes("*")) {
            if (configuredOrigins.includes(origin)) {
                callback(null, true);
            } else {
                const err = Object.assign(new Error("Origin not allowed by CORS"), { status: 403 });
                callback(err);
            }
            return;
        }
        if (!isProd) {
            callback(null, true);
            return;
        }
        const err = Object.assign(new Error("Origin not allowed by CORS"), { status: 403 });
        callback(err);
    },
    methods: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
}));

app.use("/auth", authRoutes);
app.use("/api", appRoutes);
import { authMiddleware } from "./middleware/auth";
import { requireModerator, getErrorReports, updateReportStatus } from "./controllers/errorReport.controller";
app.use("/api/errors", errorReportRoutes);
app.get("/api/admin/reports", authMiddleware, requireModerator, getErrorReports);
app.patch("/api/admin/reports/:id/status", authMiddleware, requireModerator, updateReportStatus);

app.get("/", (req, res) => {
    res.send("Server is running");
});

app.get("/health", async (req, res) => {
    const mongoose = await import("mongoose");
    const dbReady = mongoose.default.connection.readyState === 1;
    res.status(dbReady ? 200 : 503).json({
        status: dbReady ? "healthy" : "degraded",
        db: dbReady ? "connected" : "disconnected",
        timestamp: new Date().toISOString(),
    });
});

// Express global error handler: never expose stack traces, file paths, or Mongoose internals
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
    const correlationId = createCorrelationId();
    safeLogError("Unhandled request error:", err, correlationId);
    const status = typeof err?.status === "number" && err.status >= 400 && err.status < 600
        ? err.status
        : typeof err?.statusCode === "number" && err.statusCode >= 400 && err.statusCode < 600
        ? err.statusCode
        : 500;
    const isClientError = status < 500;
    res.status(status).json({
        success: false,
        msg: isClientError && typeof err?.message === "string" && !/mongo|mongoose|cast|e11000/i.test(err.message)
            ? err.message
            : "Internal server error",
        correlationId,
    });
});

export { app };

if (require.main === module) {
    validateStartupEnv();

    const PORT = Number(process.env.PORT) || 3000;
    const server = http.createServer(app);

    connectDB().then(() => {
        console.log("Database Connected");
        intializeSocket(server);
        startScheduledMessageWorker();
        server.listen(PORT, "0.0.0.0", () => {
            console.log("Server is running on port", PORT);
        });
    }).catch((error) => {
        safeLogError("Failed to start server due to database connection error:", error);
        process.exit(1);
    });

    const shutdown = () => {
        console.log("Shutting down gracefully...");
        stopScheduledMessageWorker();
        server.close(async () => {
            try {
                const { getIO } = await import("./socket/io");
                getIO().close();
            } catch {
                // Socket may not be initialized
            }
            try {
                const mongoose = await import("mongoose");
                await mongoose.default.disconnect();
            } catch {
                // Ignore disconnect errors on shutdown
            }
            console.log("HTTP server closed.");
            process.exit(0);
        });
    };

    process.on("SIGTERM", shutdown);
    process.on("SIGINT", shutdown);
}
