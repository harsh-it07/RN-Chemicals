export const MAX_IMAGE_BYTES = 2 * 1024 * 1024; // 2 MiB

export type AllowedImageMime = "image/jpeg" | "image/png" | "image/webp";

const MIME_TO_EXT: Record<AllowedImageMime, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export function isAllowedImageMime(mime: string): mime is AllowedImageMime {
  return mime in MIME_TO_EXT;
}

/**
 * Detects image format strictly from leading binary magic bytes (never trusts file extensions or MIME headers).
 */
export function detectImageMimeFromBytes(bytes: Uint8Array): AllowedImageMime | null {
  if (bytes.length < 12) return null;

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }

  // WebP: "RIFF" (0..3) + "WEBP" (8..11)
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }

  return null;
}

export function validateUploadedImage(
  declaredMime: string,
  bytes: Uint8Array,
):
  | { ok: true; mime: AllowedImageMime; ext: string }
  | { ok: false; error: string } {
  if (!bytes.length) {
    return { ok: false, error: "Uploaded file is empty." };
  }
  if (bytes.length > MAX_IMAGE_BYTES) {
    return { ok: false, error: "Image must be under 2 MB." };
  }
  if (!isAllowedImageMime(declaredMime)) {
    return { ok: false, error: "Only JPG, PNG, or WebP images are allowed." };
  }
  const sniffed = detectImageMimeFromBytes(bytes);
  if (!sniffed) {
    return {
      ok: false,
      error: "File contents do not match a valid JPG, PNG, or WebP image signature.",
    };
  }
  if (sniffed !== declaredMime) {
    return {
      ok: false,
      error: "Declared file type does not match the actual image format.",
    };
  }
  return { ok: true, mime: sniffed, ext: MIME_TO_EXT[sniffed] };
}
