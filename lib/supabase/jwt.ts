// Explicit JWT header & claim verification layer complementing Supabase Auth getClaims().

export const ALLOWED_JWT_ALGS = new Set(["ES256"]);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CLOCK_SKEW_SECONDS = 30;

export type JwtHeaderLike = {
  alg?: unknown;
  typ?: unknown;
  kid?: unknown;
};

export type JwtClaimsLike = {
  iss?: unknown;
  aud?: unknown;
  sub?: unknown;
  role?: unknown;
  exp?: unknown;
  nbf?: unknown;
  iat?: unknown;
};

export function expectedSupabaseIssuer(supabaseUrl: string): string | null {
  try {
    return `${new URL(supabaseUrl).origin}/auth/v1`;
  } catch {
    return null;
  }
}

export function validateVerifiedClaims(
  header: JwtHeaderLike | null | undefined,
  claims: JwtClaimsLike | null | undefined,
  supabaseUrl: string,
  nowSec = Math.floor(Date.now() / 1000),
): { ok: true; sub: string } | { ok: false; reason: string } {
  if (!header || typeof header !== "object") {
    return { ok: false, reason: "Missing JWT header" };
  }
  if (typeof header.alg !== "string" || !ALLOWED_JWT_ALGS.has(header.alg)) {
    return { ok: false, reason: `Disallowed JWT algorithm: ${String(header.alg)}` };
  }
  if (header.typ !== undefined && header.typ !== "JWT") {
    return { ok: false, reason: `Invalid JWT typ: ${String(header.typ)}` };
  }

  if (!claims || typeof claims !== "object") {
    return { ok: false, reason: "Missing JWT claims" };
  }

  const expectedIss = expectedSupabaseIssuer(supabaseUrl);
  if (!expectedIss || claims.iss !== expectedIss) {
    return { ok: false, reason: "Invalid JWT issuer" };
  }

  const audOk =
    claims.aud === "authenticated" ||
    (Array.isArray(claims.aud) && claims.aud.includes("authenticated"));
  if (!audOk) {
    return { ok: false, reason: "Invalid JWT audience" };
  }

  if (claims.role !== "authenticated") {
    return { ok: false, reason: "Invalid JWT role/purpose" };
  }

  if (typeof claims.sub !== "string" || !UUID_RE.test(claims.sub)) {
    return { ok: false, reason: "Invalid JWT subject" };
  }

  if (typeof claims.exp !== "number" || !Number.isFinite(claims.exp) || claims.exp <= nowSec) {
    return { ok: false, reason: "JWT expired or missing exp" };
  }

  if (claims.nbf !== undefined) {
    if (
      typeof claims.nbf !== "number" ||
      !Number.isFinite(claims.nbf) ||
      claims.nbf > nowSec + CLOCK_SKEW_SECONDS
    ) {
      return { ok: false, reason: "JWT not yet valid" };
    }
  }

  if (claims.iat !== undefined) {
    if (
      typeof claims.iat !== "number" ||
      !Number.isFinite(claims.iat) ||
      claims.iat > nowSec + CLOCK_SKEW_SECONDS
    ) {
      return { ok: false, reason: "JWT issued in the future" };
    }
  }

  return { ok: true, sub: claims.sub };
}
