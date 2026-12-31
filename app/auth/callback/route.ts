import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { safeNextPath } from "@/lib/supabase/auth";
import { createClient } from "@/lib/supabase/server";
import { url, key } from "@/lib/supabase/env";

const emailOtpTypes = new Set<EmailOtpType>([
  "signup",
  "magiclink",
  "recovery",
  "invite",
  "email_change",
  "email",
]);

function getOrigin(request: NextRequest): string {
  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  if (
    process.env.NODE_ENV !== "development" &&
    forwardedHost &&
    /^[a-zA-Z0-9.-]+(?::\d+)?$/.test(forwardedHost)
  ) {
    return `https://${forwardedHost}`;
  }
  return request.nextUrl.origin;
}

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const code = params.get("code");
  const tokenHash = params.get("token_hash");
  const type = params.get("type") as EmailOtpType | null;
  const next = safeNextPath(params.get("next"), "/account");
  const origin = getOrigin(request);

  let ok = false;
  if (url && key) {
    const supabase = await createClient();
    if (code) {
      ok = !(await supabase.auth.exchangeCodeForSession(code)).error;
    } else if (tokenHash && type && emailOtpTypes.has(type)) {
      ok = !(await supabase.auth.verifyOtp({ type, token_hash: tokenHash })).error;
    }
  }

  const target = ok ? new URL(next, origin) : new URL("/account?error=link", origin);
  const response = NextResponse.redirect(target);
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
