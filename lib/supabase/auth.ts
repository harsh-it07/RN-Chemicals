// Pure, framework-agnostic access-control and redirect validation helpers.

const PUBLIC_EXACT_PATHS = new Set([
  "/",
  "/products",
  "/contact",
  "/account",
  "/auth/callback",
]);

const ALLOWED_NEXT_EXACT_PATHS = new Set([
  "/",
  "/products",
  "/contact",
  "/account",
  "/admin",
]);

const LOCAL_ORIGIN = "https://app.local";

function normalizePathname(rawPath: string): string {
  const lowered = rawPath.toLowerCase();
  if (lowered.length > 1 && lowered.endsWith("/")) {
    return lowered.slice(0, -1);
  }
  return lowered;
}

export function isApiPath(pathname: string): boolean {
  const p = normalizePathname(pathname);
  return p === "/api" || p.startsWith("/api/");
}

export function isAdminPath(pathname: string): boolean {
  const p = normalizePathname(pathname);
  return p === "/admin" || p.startsWith("/admin/");
}

// Deny-by-default route allowlist: any route not explicitly listed here requires authentication.
export function isPublicPath(pathname: string): boolean {
  const p = normalizePathname(pathname);
  if (PUBLIC_EXACT_PATHS.has(p)) return true;
  // Allow only strict positive integer public product detail routes (e.g. /products/41).
  if (/^\/products\/[1-9]\d*$/.test(p)) return true;
  return false;
}

function isAllowedNextPathname(pathname: string): boolean {
  const p = normalizePathname(pathname);
  if (ALLOWED_NEXT_EXACT_PATHS.has(p)) return true;
  if (/^\/products\/[1-9]\d*$/.test(p)) return true;
  if (p.startsWith("/admin/")) return true;
  return false;
}

// Allows only single-slash relative app paths on known routes (blocks open redirects & control chars).
export function safeNextPath(
  raw: string | null | undefined,
  fallback = "/account",
): string {
  if (!raw || typeof raw !== "string") return fallback;
  // Reject leading/trailing whitespace, control characters, backslashes, or protocol-relative URLs.
  if (
    raw !== raw.trim() ||
    /[\u0000-\u001f\u007f\\]/.test(raw) ||
    !raw.startsWith("/") ||
    raw.startsWith("//")
  ) {
    return fallback;
  }

  let parsed: URL;
  try {
    parsed = new URL(raw, LOCAL_ORIGIN);
  } catch {
    return fallback;
  }

  if (parsed.origin !== LOCAL_ORIGIN) return fallback;
  if (!isAllowedNextPathname(parsed.pathname)) return fallback;

  return `${parsed.pathname}${parsed.search}${parsed.hash}`;
}
