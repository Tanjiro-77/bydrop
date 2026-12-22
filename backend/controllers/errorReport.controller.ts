import { NextFunction, Response } from "express";
import { isValidObjectId } from "mongoose";
import { AuthRequest } from "../middleware/auth";
import AppErrorReport from "../modals/AppErrorReport";
import User from "../modals/User";
import { uploadImageToCloudinary } from "../services/cloudinary.service";
import { isAllowedCloudinaryUrl, stripHtmlTags } from "../utils/sanitize";
import { checkRateLimit } from "../utils/rateLimit";
import { safeLogError } from "../utils/logger";

/**
 * Middleware ensuring only moderators can inspect or triage global bug reports
 */
export async function requireModerator(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try {
        if (!req.userId) {
            res.status(401).json({ success: false, msg: "Unauthorized" });
            return;
        }
        const user = await User.findById(req.userId).select("isModerator isDeleted").lean();
        if (!user || (user as any).isDeleted || !user.isModerator) {
            res.status(403).json({ success: false, msg: "Forbidden: Moderator access required" });
            return;
        }
        const allowlist = (process.env.ADMIN_USER_IDS || "")
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean);
        if (allowlist.length > 0 && !allowlist.includes(req.userId.toString())) {
            res.status(403).json({ success: false, msg: "Forbidden: Admin allowlist required" });
            return;
        }
        next();
    } catch {
        res.status(500).json({ success: false, msg: "Failed to verify permissions" });
    }
}

/**
 * Submit a bug report or error report from the client
 */
export async function submitErrorReport(req: AuthRequest, res: Response): Promise<void> {
    try {
        const {
            title,
            description,
            type = "bug_report",
            category = "other",
            screenshotBase64,
            deviceInfo,
            stackTrace,
            breadcrumbs,
        } = req.body ?? {};

        if (typeof title !== "string" || !title.trim() || typeof description !== "string" || !description.trim()) {
            res.status(400).json({
                success: false,
                msg: "Title and description are required.",
            });
            return;
        }

        const allowedTypes = ["crash", "bug_report", "unhandled_promise", "api_error", "feedback"] as const;
        const allowedCategories = ["crash", "ui_glitch", "network", "audio_call", "auth", "other"] as const;
        const safeType = allowedTypes.includes(type) ? type : "bug_report";
        const safeCategory = allowedCategories.includes(category) ? category : "other";
        const safeTitle = stripHtmlTags(title, 300);
        const safeDescription = stripHtmlTags(description, 5000);
        if (!safeTitle || !safeDescription) {
            res.status(400).json({ success: false, msg: "Valid title and description are required." });
            return;
        }

        let screenshotUrl: string | undefined = undefined;
        let screenshotUploadFailed = false;

        // If a screenshot was attached as base64 data URI, rate-limit Cloudinary uploads & validate before uploading
        if (screenshotBase64 && typeof screenshotBase64 === "string" && screenshotBase64.startsWith("data:image/")) {
            const uploadBucketKey = `cloudinary_report:${req.userId || req.ip || "anon"}`;
            if (checkRateLimit(uploadBucketKey, 5, 60 * 60 * 1000)) {
                try {
                    const uploaded = await uploadImageToCloudinary(screenshotBase64, "bydrop_error_reports");
                    if (uploaded) screenshotUrl = uploaded;
                    else screenshotUploadFailed = true;
                } catch {
                    screenshotUploadFailed = true;
                }
            } else {
                screenshotUploadFailed = true;
            }
        } else if (screenshotBase64 && typeof screenshotBase64 === "string" && isAllowedCloudinaryUrl(screenshotBase64)) {
            screenshotUrl = screenshotBase64.trim();
        }

        // Sanitize & bound untrusted telemetry fields
        const safeStackTrace = typeof stackTrace === "string" ? stackTrace.slice(0, 8000) : undefined;
        const safeDeviceInfo =
            deviceInfo && typeof deviceInfo === "object" && !Array.isArray(deviceInfo)
                ? Object.fromEntries(
                      Object.entries(deviceInfo)
                          .slice(0, 20)
                          .filter(([k]) => typeof k === "string" && k.length <= 40)
                          .map(([k, v]) => [k, typeof v === "string" ? stripHtmlTags(v, 200) : (typeof v === "number" || typeof v === "boolean" ? v : String(v ?? "").slice(0, 200))])
                  )
                : undefined;
        const safeBreadcrumbs = Array.isArray(breadcrumbs)
            ? breadcrumbs.slice(-40).map((b: any) => ({
                  timestamp: typeof b?.timestamp === "string" ? b.timestamp.slice(0, 40) : undefined,
                  category: typeof b?.category === "string" ? stripHtmlTags(b.category, 60) : undefined,
                  message: typeof b?.message === "string" ? stripHtmlTags(b.message, 500) : undefined,
              }))
            : undefined;

        const report = await AppErrorReport.create({
            userId: req.userId || undefined,
            type: safeType,
            title: safeTitle,
            description: safeDescription,
            category: safeCategory,
            screenshotUrl,
            deviceInfo: safeDeviceInfo,
            stackTrace: safeStackTrace,
            breadcrumbs: safeBreadcrumbs,
            status: "open",
        });

        console.log(`[Error Telemetry] New report registered (#${report._id}) [${report.type}]`);

        res.status(201).json({
            success: true,
            msg: screenshotUploadFailed
                ? "Error report submitted (screenshot could not be attached)."
                : "Error report submitted successfully. Thank you!",
            reportId: report._id,
            screenshotAttached: Boolean(screenshotUrl),
        });
    } catch (error: any) {
        safeLogError("Error submitting bug report:", error);
        res.status(500).json({
            success: false,
            msg: "Failed to submit error report.",
        });
    }
}

/**
 * Get list of reported bugs/crashes (for admin/developer inspection)
 */
export async function getErrorReports(req: AuthRequest, res: Response): Promise<void> {
    try {
        const { status, type, limit = 50, page = 1 } = req.query;

        const filter: Record<string, any> = {};
        if (typeof status === "string" && status.trim()) filter.status = status.trim();
        if (typeof type === "string" && type.trim()) filter.type = type.trim();

        const limitNum = Math.floor(Math.max(1, Math.min(Number(limit) || 50, 100)));
        const pageNum = Math.floor(Math.max(1, Number(page) || 1));
        const skip = (pageNum - 1) * limitNum;

        const [reports, total] = await Promise.all([
            AppErrorReport.find(filter)
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limitNum)
                .populate("userId", "name email avatar")
                .lean(),
            AppErrorReport.countDocuments(filter),
        ]);

        res.json({
            success: true,
            reports,
            total,
            page: pageNum,
            totalPages: Math.ceil(total / limitNum),
        });
    } catch (error: any) {
        safeLogError("Error fetching error reports:", error);
        res.status(500).json({
            success: false,
            msg: "Failed to fetch error reports.",
        });
    }
}

/**
 * Update error report status (open, investigating, resolved, dismissed)
 */
export async function updateReportStatus(req: AuthRequest, res: Response): Promise<void> {
    try {
        const { id } = req.params;
        const { status, adminNotes } = req.body ?? {};

        if (!status || !["open", "investigating", "resolved", "dismissed"].includes(status)) {
            res.status(400).json({
                success: false,
                msg: "Valid status ('open', 'investigating', 'resolved', 'dismissed') is required.",
            });
            return;
        }

        if (!id || !isValidObjectId(id)) {
            res.status(400).json({ success: false, msg: "Invalid report id." });
            return;
        }

        // Sanitize admin notes: strip any HTML/script tags before persisting
        const safeAdminNotes =
            adminNotes !== undefined
                ? String(adminNotes).replace(/<[^>]*>/g, "").trim().slice(0, 2000)
                : undefined;

        const report = await AppErrorReport.findByIdAndUpdate(
            id,
            { status, ...(safeAdminNotes !== undefined ? { adminNotes: safeAdminNotes } : {}) },
            { new: true }
        );

        if (!report) {
            res.status(404).json({ success: false, msg: "Report not found." });
            return;
        }

        res.json({
            success: true,
            msg: "Report status updated.",
            report,
        });
    } catch (error: any) {
        safeLogError("Error updating report status:", error);
        res.status(500).json({
            success: false,
            msg: "Failed to update report status.",
        });
    }
}
