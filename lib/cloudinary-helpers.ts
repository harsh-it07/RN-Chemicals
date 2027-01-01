import { createHash, randomUUID } from "node:crypto";

const CLOUD_NAME_RE = /^[a-z0-9][a-z0-9_-]{1,62}$/i;
const ALLOWED_IMAGE_EXTS = new Set(["jpg", "png", "webp"]);
const EXCLUDED_SIGN_KEYS = new Set([
  "file",
  "cloud_name",
  "resource_type",
  "api_key",
  "signature",
]);

export const CLOUDINARY_PRODUCTS_FOLDER = "rn-chemicals/products";

export function validateCloudinaryCloudName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return CLOUD_NAME_RE.test(trimmed) ? trimmed : null;
}

export function buildCloudinaryUploadEndpoint(cloudName: string): string {
  const valid = validateCloudinaryCloudName(cloudName);
  if (!valid) {
    throw new Error("Invalid Cloudinary cloud name.");
  }
  return `https://api.cloudinary.com/v1_1/${encodeURIComponent(valid)}/image/upload`;
}

export function buildProductPublicId(): string {
  return randomUUID();
}

export function isAllowedImageExt(ext: string): boolean {
  return ALLOWED_IMAGE_EXTS.has(ext.toLowerCase());
}

/**
 * Computes Cloudinary's SHA-256 hex signature for signed server-side REST uploads.
 */
export function signCloudinaryParams(
  params: Record<string, string | number>,
  apiSecret: string,
): string {
  if (!apiSecret || /[\u0000-\u001f\u007f]/.test(apiSecret)) {
    throw new Error("Invalid Cloudinary API secret.");
  }
  const canonical = Object.entries(params)
    .filter(([k, v]) => !EXCLUDED_SIGN_KEYS.has(k) && v !== "" && v !== undefined)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join("&");

  return createHash("sha256").update(`${canonical}${apiSecret}`).digest("hex");
}

/**
 * Accepts only strict HTTPS delivery URLs on res.cloudinary.com scoped to our cloud name.
 */
export function validateCloudinarySecureUrl(
  rawUrl: unknown,
  expectedCloudName: string,
): string | null {
  const validCloud = validateCloudinaryCloudName(expectedCloudName);
  if (!validCloud || typeof rawUrl !== "string") return null;
  if (/[\u0000-\u001f\u007f\\\s]/.test(rawUrl)) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 500) return null;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") return null;
    if (parsed.hostname !== "res.cloudinary.com") return null;
    if (parsed.username || parsed.password || parsed.search || parsed.hash) return null;
    const expectedPrefix = `/${validCloud}/image/upload/`;
    if (!parsed.pathname.startsWith(expectedPrefix)) return null;
    if (parsed.pathname.includes("..")) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}
