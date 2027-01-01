import {
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { withTimeout } from "./rate-limit";
import {
  buildR2Endpoint,
  buildR2PublicUrl,
  parseR2PublicBaseUrl,
  validateR2AccountId,
  validateR2BucketName,
  validateR2ObjectKey,
} from "./r2-keys";

const MAX_PRIVATE_READ_BYTES = 10 * 1024 * 1024;
const DEFAULT_R2_TIMEOUT_MS = 8_000;

let cachedClient: { cacheKey: string; client: S3Client } | null = null;

type BaseCredentials = {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
};

function getBaseCredentials(): BaseCredentials | null {
  const accountId = validateR2AccountId(process.env.R2_ACCOUNT_ID);
  const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim() || "";
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim() || "";
  if (!accountId || !accessKeyId || !secretAccessKey) return null;
  return { accountId, accessKeyId, secretAccessKey };
}

function getClient(creds: BaseCredentials): S3Client {
  const cacheKey = `${creds.accountId}:${creds.accessKeyId}`;
  if (cachedClient && cachedClient.cacheKey === cacheKey) {
    return cachedClient.client;
  }
  const client = new S3Client({
    region: "auto",
    endpoint: buildR2Endpoint(creds.accountId),
    credentials: {
      accessKeyId: creds.accessKeyId,
      secretAccessKey: creds.secretAccessKey,
    },
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
  cachedClient = { cacheKey, client };
  return client;
}

function getImagesConfig() {
  const creds = getBaseCredentials();
  const bucket = validateR2BucketName(process.env.R2_IMAGES_BUCKET);
  const publicBase = parseR2PublicBaseUrl(process.env.R2_PUBLIC_IMAGES_URL);
  if (!creds || !bucket || !publicBase) return null;
  return { creds, bucket, publicBaseUrl: publicBase.href };
}

function getPrivateConfig() {
  const creds = getBaseCredentials();
  const bucket = validateR2BucketName(process.env.R2_PRIVATE_BUCKET);
  const imagesBucket = validateR2BucketName(process.env.R2_IMAGES_BUCKET);
  // Enforce bucket separation so customer PDF bills can never land in a public images bucket.
  if (!creds || !bucket || (imagesBucket && bucket === imagesBucket)) return null;
  return { creds, bucket };
}

export function isR2ImagesConfigured(): boolean {
  return getImagesConfig() !== null;
}

export function isR2PrivateConfigured(): boolean {
  return getPrivateConfig() !== null;
}

export async function uploadR2ProductImage(
  objectKey: string,
  bytes: Uint8Array,
  contentType: string,
  timeoutMs = DEFAULT_R2_TIMEOUT_MS,
): Promise<string> {
  const cfg = getImagesConfig();
  if (!cfg) {
    throw new Error("Cloudflare R2 images bucket is not configured.");
  }
  const safeKey = validateR2ObjectKey(objectKey, "products/");
  if (!safeKey) {
    throw new Error("Invalid product image object key.");
  }

  const client = getClient(cfg.creds);
  await withTimeout(
    client.send(
      new PutObjectCommand({
        Bucket: cfg.bucket,
        Key: safeKey,
        Body: bytes,
        ContentType: contentType,
        CacheControl: "public, max-age=31536000, immutable",
      }),
    ),
    timeoutMs,
    "R2 image upload",
  );

  return buildR2PublicUrl(cfg.publicBaseUrl, safeKey);
}

export async function getR2PrivatePdf(
  objectKey: string,
  timeoutMs = 5_000,
): Promise<Uint8Array | null> {
  const cfg = getPrivateConfig();
  if (!cfg) return null;
  const safeKey = validateR2ObjectKey(objectKey, "bills/");
  if (!safeKey) {
    throw new Error("Invalid bill object key.");
  }

  const client = getClient(cfg.creds);
  try {
    const out = await withTimeout(
      client.send(
        new GetObjectCommand({
          Bucket: cfg.bucket,
          Key: safeKey,
        }),
      ),
      timeoutMs,
      "R2 PDF read",
    );

    if (!out.Body) return null;
    if (
      typeof out.ContentLength === "number" &&
      out.ContentLength > MAX_PRIVATE_READ_BYTES
    ) {
      throw new Error("Stored PDF exceeds maximum allowed size.");
    }

    const bytes = await withTimeout(
      out.Body.transformToByteArray(),
      timeoutMs,
      "R2 PDF stream",
    );
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_PRIVATE_READ_BYTES) {
      return null;
    }
    return bytes;
  } catch (err) {
    const code =
      (err as { name?: string; $metadata?: { httpStatusCode?: number } })?.name;
    const status = (err as { $metadata?: { httpStatusCode?: number } })?.$metadata
      ?.httpStatusCode;
    if (code === "NoSuchKey" || code === "NotFound" || status === 404) {
      return null;
    }
    throw err;
  }
}

export async function putR2PrivatePdf(
  objectKey: string,
  bytes: Uint8Array,
  filename: string,
  timeoutMs = 5_000,
): Promise<void> {
  const cfg = getPrivateConfig();
  if (!cfg) return;
  const safeKey = validateR2ObjectKey(objectKey, "bills/");
  if (!safeKey) {
    throw new Error("Invalid bill object key.");
  }
  const safeFilename =
    filename.replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 100) || "bill.pdf";

  const client = getClient(cfg.creds);
  await withTimeout(
    client.send(
      new PutObjectCommand({
        Bucket: cfg.bucket,
        Key: safeKey,
        Body: bytes,
        ContentType: "application/pdf",
        CacheControl: "private, no-store",
        ContentDisposition: `attachment; filename="${safeFilename}"`,
      }),
    ),
    timeoutMs,
    "R2 PDF upload",
  );
}
