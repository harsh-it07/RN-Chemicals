import {
  buildCloudinaryUploadEndpoint,
  buildProductPublicId,
  CLOUDINARY_PRODUCTS_FOLDER,
  isAllowedImageExt,
  signCloudinaryParams,
  validateCloudinaryCloudName,
  validateCloudinarySecureUrl,
} from "./cloudinary-helpers";

const DEFAULT_UPLOAD_TIMEOUT_MS = 15_000;

type CloudinaryConfig = {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
};

function getCloudinaryConfig(): CloudinaryConfig | null {
  const cloudName = validateCloudinaryCloudName(process.env.CLOUDINARY_CLOUD_NAME);
  const apiKey = process.env.CLOUDINARY_API_KEY?.trim() || "";
  const apiSecret = process.env.CLOUDINARY_API_SECRET?.trim() || "";
  if (!cloudName || !apiKey || !apiSecret) return null;
  return { cloudName, apiKey, apiSecret };
}

export function isCloudinaryConfigured(): boolean {
  return getCloudinaryConfig() !== null;
}

export async function uploadCloudinaryProductImage(
  bytes: Uint8Array,
  mime: string,
  ext: string,
  timeoutMs = DEFAULT_UPLOAD_TIMEOUT_MS,
): Promise<string> {
  const cfg = getCloudinaryConfig();
  if (!cfg) {
    throw new Error("Cloudinary is not configured.");
  }
  if (!isAllowedImageExt(ext)) {
    throw new Error("Unsupported product image extension.");
  }

  const timestamp = Math.floor(Date.now() / 1000);
  const publicId = buildProductPublicId();
  const signedParams = {
    folder: CLOUDINARY_PRODUCTS_FOLDER,
    overwrite: "false",
    public_id: publicId,
    timestamp: String(timestamp),
  };
  const signature = signCloudinaryParams(signedParams, cfg.apiSecret);

  // Copy into a plain ArrayBuffer-backed Blob for strict DOM/Node BodyInit compatibility.
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const form = new FormData();
  form.append("file", new Blob([copy], { type: mime }), `${publicId}.${ext}`);
  form.append("api_key", cfg.apiKey);
  form.append("timestamp", signedParams.timestamp);
  form.append("folder", signedParams.folder);
  form.append("public_id", signedParams.public_id);
  form.append("overwrite", signedParams.overwrite);
  form.append("signature", signature);

  const endpoint = buildCloudinaryUploadEndpoint(cfg.cloudName);
  const response = await fetch(endpoint, {
    method: "POST",
    body: form,
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!response.ok) {
    throw new Error(`Cloudinary upload failed with HTTP ${response.status}.`);
  }

  const data = (await response.json()) as { secure_url?: unknown };
  const safeUrl = validateCloudinarySecureUrl(data.secure_url, cfg.cloudName);
  if (!safeUrl) {
    throw new Error("Cloudinary returned an invalid image URL.");
  }

  return safeUrl;
}
