const STRICT_EMAIL_RE = /^[^\s@?#&;<>'",:\/\\]+@[^\s@?#&;<>'",:\/\\]+\.[^\s@?#&;<>'",:\/\\]{2,}$/;
const LOCAL_PRODUCT_IMAGE_RE = /^\/products\/[A-Za-z0-9][A-Za-z0-9._-]*$/;

export function isValidEmailAddress(raw: unknown): raw is string {
  if (typeof raw !== "string") return false;
  if (/[\u0000-\u001f\u007f]/.test(raw)) return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 200) return false;
  return STRICT_EMAIL_RE.test(trimmed);
}

/**
 * Returns a safe mailto: href only for strictly validated single email addresses
 * (blocks ?subject= / &body= / header-injection query parameters).
 */
export function safeMailtoHref(raw: unknown): string | null {
  if (!isValidEmailAddress(raw)) return null;
  return `mailto:${encodeURIComponent(raw.trim()).replaceAll("%40", "@")}`;
}

/**
 * Allows only local /products/<file> paths or strict https:// URLs with no credentials,
 * whitespace, or control characters (blocks javascript:, data:, http:, //evil, etc.).
 */
export function safeImageSrc(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  if (/[\u0000-\u001f\u007f\\]/.test(raw)) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 500) return null;
  if (/\s/.test(trimmed)) return null;
  if (LOCAL_PRODUCT_IMAGE_RE.test(trimmed) && !trimmed.includes("..")) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") return null;
    if (parsed.username || parsed.password) return null;
    if (!parsed.hostname || parsed.pathname === "/") return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * Returns a strict tel: href keeping only digits and an optional leading +.
 */
export function safeTelHref(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!/^\+?[0-9][0-9 -]{8,14}$/.test(trimmed)) return null;
  const normalized = trimmed.replace(/[ -]/g, "");
  return `tel:${normalized}`;
}
