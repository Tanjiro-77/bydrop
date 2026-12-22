import { v2 as cloudinary } from "cloudinary";
import { isAllowedCloudinaryUrl } from "../utils/sanitize";

function ensureCloudinaryConfigured() {
    cloudinary.config({
        cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
        api_key: process.env.CLOUDINARY_API_KEY,
        api_secret: process.env.CLOUDINARY_API_SECRET,
        secure: true,
    });
}

const ALLOWED_IMAGE_DATA_URI_RE = /^data:(image\/(?:jpeg|jpg|png|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/i;
export const MAX_CLOUDINARY_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB

function hasValidImageMagicBytes(buf: Buffer, mime: string): boolean {
    if (buf.length < 12) return false;
    const lower = mime.toLowerCase();
    if (lower === "image/jpeg" || lower === "image/jpg") {
        return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    }
    if (lower === "image/png") {
        return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
    }
    if (lower === "image/gif") {
        return buf.subarray(0, 4).toString("ascii") === "GIF8";
    }
    if (lower === "image/webp") {
        return buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP";
    }
    return false;
}

/**
 * Validates image MIME type, magic bytes, and size before uploading to Cloudinary.
 */
export function validateBase64ImageUpload(imageUri: string): { mime: string; bytes: number } {
    if (typeof imageUri !== "string") {
        throw new Error("Invalid image payload");
    }
    const trimmed = imageUri.trim();
    const match = trimmed.match(ALLOWED_IMAGE_DATA_URI_RE);
    if (!match) {
        throw new Error("Unsupported image format. Only JPEG, PNG, WEBP, and GIF are allowed.");
    }
    const mime = match[1].toLowerCase();
    const b64 = match[2].replace(/\s+/g, "");
    const buf = Buffer.from(b64, "base64");
    if (buf.length === 0 || buf.length > MAX_CLOUDINARY_IMAGE_BYTES) {
        throw new Error("Image exceeds maximum allowed size of 10MB");
    }
    if (!hasValidImageMagicBytes(buf, mime)) {
        throw new Error("Image file contents do not match declared MIME type");
    }
    return { mime, bytes: buf.length };
}

/**
 * Upload a validated image (base64 data URI or existing Cloudinary HTTPS URL) to Cloudinary.
 */
export async function uploadImageToCloudinary(imageUri: string, folder: string = "bydrop_reports"): Promise<string> {
    if (isAllowedCloudinaryUrl(imageUri)) {
        return imageUri.trim();
    }

    const trimmedUri = typeof imageUri === "string" ? imageUri.trim() : "";
    validateBase64ImageUpload(trimmedUri);

    try {
        if (!process.env.CLOUDINARY_CLOUD_NAME || !process.env.CLOUDINARY_API_KEY || !process.env.CLOUDINARY_API_SECRET) {
            throw new Error("Cloudinary is not configured on the server");
        }
        ensureCloudinaryConfigured();

        const uploadResponse = await cloudinary.uploader.upload(trimmedUri, {
            folder,
            resource_type: "image",
            allowed_formats: ["jpg", "jpeg", "png", "webp", "gif"],
            transformation: [{ quality: "auto", fetch_format: "auto" }],
        });

        return uploadResponse.secure_url;
    } catch (error) {
        console.error("Failed to upload image to Cloudinary:", error instanceof Error ? error.message : "Upload error");
        throw new Error("Image upload failed");
    }
}

export default cloudinary;
