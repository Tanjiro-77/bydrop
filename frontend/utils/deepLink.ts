const OBJECT_ID_RE = /^[a-fA-F0-9]{24}$/;
const INVITE_CODE_RE = /^[a-fA-F0-9]{12,32}$/;

const ALLOWED_STATIC_ROUTES = new Set([
  "/",
  "/onboarding",
  "/(auth)/welcome",
  "/(auth)/login",
  "/(auth)/register",
  "/(auth)/completeProfile",
  "/(main)/home",
  "/(main)/settings",
  "/(main)/qrCode",
  "/(main)/vault",
  "/(main)/about",
  "/(main)/newConversationModal",
  "/(legal)/privacyPolicy",
  "/(legal)/security",
]);

const ALLOWED_DEEP_LINK_SCHEMES = new Set(["bydrop:", "com.bydrop.chat:"]);
const ALLOWED_UNIVERSAL_HOSTS = new Set(["bydropp.vercel.app"]);

/**
 * Validates and sanitizes incoming deep-link / native Intent paths before Expo Router navigates.
 * Rejects unapproved schemes, unknown hosts, path traversal, and malformed IDs.
 */
export function sanitizeNavigationPath(rawPath: string, initial: boolean): string | null {
  try {
    if (!rawPath || typeof rawPath !== "string") {
      return "/";
    }
    const trimmed = rawPath.trim();
    if (!trimmed || trimmed.length > 1024) {
      return "/";
    }

    if (trimmed.includes("oauthredirect") || trimmed.includes("oauth2redirect")) {
      return initial ? "/" : null;
    }

    let pathname = trimmed;
    let searchParams = new URLSearchParams();

    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)) {
      const parsed = new URL(trimmed);
      const scheme = parsed.protocol.toLowerCase();
      if (scheme === "https:") {
        if (!ALLOWED_UNIVERSAL_HOSTS.has(parsed.hostname.toLowerCase())) {
          return "/";
        }
        pathname = parsed.pathname || "/";
      } else if (ALLOWED_DEEP_LINK_SCHEMES.has(scheme)) {
        // Handle both bydrop://u/<id> (host='u', pathname='/<id>') and bydrop:///u/<id>
        const hostPart = parsed.hostname ? `/${parsed.hostname}` : "";
        pathname = `${hostPart}${parsed.pathname || ""}` || "/";
      } else {
        return "/";
      }
      searchParams = parsed.searchParams;
    } else if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
      // Reject non-hierarchical schemes like javascript:, data:, file:, intent:
      return "/";
    } else {
      const qIdx = trimmed.indexOf("?");
      const rawPathname = qIdx >= 0 ? trimmed.slice(0, qIdx) : trimmed;
      const rawQuery = qIdx >= 0 ? trimmed.slice(qIdx + 1) : "";
      pathname = rawPathname.startsWith("/") ? rawPathname : `/${rawPathname}`;
      searchParams = new URLSearchParams(rawQuery);
    }

    // Block path traversal or control characters
    if (pathname.includes("..") || /[\x00-\x1f\x7f\\]/.test(pathname)) {
      return "/";
    }

    const normalized = pathname !== "/" ? pathname.replace(/\/+$/, "") : "/";

    if (ALLOWED_STATIC_ROUTES.has(normalized)) {
      return normalized;
    }

    // Invite user deep link: /u/<24-hex-userId>
    const userMatch = normalized.match(/^\/u\/([a-fA-F0-9]{24})$/);
    if (userMatch) {
      return `/(main)/qrCode?inviteUserId=${userMatch[1]}`;
    }

    // Invite group deep link: /g/<12..32-hex-inviteCode>
    const groupMatch = normalized.match(/^\/g\/([a-fA-F0-9]{12,32})$/);
    if (groupMatch) {
      return `/(main)/qrCode?inviteGroupCode=${groupMatch[1]}`;
    }

    // Conversation route requires a valid 24-hex conversation ID
    if (normalized === "/(main)/conversation" || normalized === "/conversation") {
      const id = (searchParams.get("id") || "").trim();
      if (!OBJECT_ID_RE.test(id)) {
        return "/";
      }
      return `/(main)/conversation?id=${id}`;
    }

    // Contact profile route requires a valid 24-hex userId or conversationId
    if (normalized === "/(main)/contactProfile" || normalized === "/contactProfile") {
      const userId = (searchParams.get("userId") || "").trim();
      const conversationId = (searchParams.get("conversationId") || "").trim();
      if ((userId && !OBJECT_ID_RE.test(userId)) || (conversationId && !OBJECT_ID_RE.test(conversationId))) {
        return "/";
      }
      if (!userId && !conversationId) {
        return "/";
      }
      const next = new URLSearchParams();
      if (userId) next.set("userId", userId);
      if (conversationId) next.set("conversationId", conversationId);
      return `/(main)/contactProfile?${next.toString()}`;
    }

    return "/";
  } catch {
    return "/";
  }
}

/**
 * Strictly validates QR scanner / manual invite payloads.
 * Only accepts raw 24-hex user IDs or official bydropp.vercel.app / bydrop:// / com.bydrop.chat:// user & group invite links.
 */
export function parseBydropQrPayload(
  raw: string
):
  | { valid: true; kind: "user"; userId: string }
  | { valid: true; kind: "group"; inviteCode: string }
  | { valid: false; reason: string } {
  const trimmed = (raw || "").trim();
  if (!trimmed || trimmed.length > 512) {
    return { valid: false, reason: "Please enter a valid Bydrop user ID or invite link." };
  }

  if (OBJECT_ID_RE.test(trimmed)) {
    return { valid: true, kind: "user", userId: trimmed };
  }

  if (INVITE_CODE_RE.test(trimmed)) {
    return { valid: true, kind: "group", inviteCode: trimmed };
  }

  try {
    const parsed = new URL(trimmed);
    const scheme = parsed.protocol.toLowerCase();
    let pathToCheck = "";

    if (scheme === "https:") {
      if (!ALLOWED_UNIVERSAL_HOSTS.has(parsed.hostname.toLowerCase())) {
        return { valid: false, reason: "Unrecognized invite domain. Only official bydropp.vercel.app links are allowed." };
      }
      pathToCheck = parsed.pathname;
    } else if (ALLOWED_DEEP_LINK_SCHEMES.has(scheme)) {
      pathToCheck = `${parsed.hostname ? `/${parsed.hostname}` : ""}${parsed.pathname}`;
    } else {
      return { valid: false, reason: "Unsupported link scheme in QR code." };
    }

    const cleanPath = pathToCheck.replace(/\/+$/, "");
    const userMatch = cleanPath.match(/^\/u\/([a-fA-F0-9]{24})$/);
    if (userMatch) {
      return { valid: true, kind: "user", userId: userMatch[1] };
    }

    const groupMatch = cleanPath.match(/^\/g\/([a-fA-F0-9]{12,32})$/);
    if (groupMatch) {
      return { valid: true, kind: "group", inviteCode: groupMatch[1] };
    }

    return { valid: false, reason: "QR code does not contain a valid Bydrop user or group invite." };
  } catch {
    return { valid: false, reason: "Malformed Bydrop QR code or invite link." };
  }
}

/**
 * Allows only safe external URL schemes when opening links from message bubbles.
 */
export function isSafeExternalUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL((rawUrl || "").trim());
    return ["https:", "http:", "mailto:", "tel:"].includes(parsed.protocol.toLowerCase());
  } catch {
    return false;
  }
}
