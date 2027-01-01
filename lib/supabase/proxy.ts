import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { isApiPath, isPublicPath } from "./auth";
import { key, url } from "./env";
import { validateVerifiedClaims } from "./jwt";

const cacheHeaders = ["cache-control", "expires", "pragma"] as const;

function denyUnauthenticated(
  request: NextRequest,
  sourceResponse: NextResponse,
  sessionError: boolean,
): NextResponse {
  if (isApiPath(request.nextUrl.pathname)) {
    const res = NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    res.headers.set("Cache-Control", "private, no-store");
    for (const cookie of sourceResponse.cookies.getAll()) {
      res.cookies.set(cookie);
    }
    return res;
  }

  const loginUrl = request.nextUrl.clone();
  loginUrl.pathname = "/account";
  loginUrl.search = "";
  loginUrl.searchParams.set(
    "next",
    `${request.nextUrl.pathname}${request.nextUrl.search}`,
  );
  if (sessionError) {
    loginUrl.searchParams.set("reason", "session");
  }

  const redirectResponse = NextResponse.redirect(loginUrl);
  redirectResponse.headers.set("Cache-Control", "private, no-store");
  for (const cookie of sourceResponse.cookies.getAll()) {
    redirectResponse.cookies.set(cookie);
  }
  for (const header of cacheHeaders) {
    const value = sourceResponse.headers.get(header);
    if (value) redirectResponse.headers.set(header, value);
  }
  return redirectResponse;
}

// Deny-by-default session proxy: refreshes Auth cookies and blocks non-public routes when unauthenticated.
export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });
  const pathname = request.nextUrl.pathname;
  const requiresAuth = !isPublicPath(pathname);

  // Fast path: anonymous visitors on public pages don't need a Supabase Auth roundtrip.
  const hasAuthCookie = request.cookies
    .getAll()
    .some((cookie) => cookie.name.startsWith("sb-"));
  if (!requiresAuth && !hasAuthCookie) {
    if (pathname.startsWith("/account") || pathname.startsWith("/auth")) {
      supabaseResponse.headers.set("Cache-Control", "private, no-store");
    }
    if (pathname.startsWith("/auth")) {
      supabaseResponse.headers.set("Referrer-Policy", "no-referrer");
    }
    return supabaseResponse;
  }

  // Fail closed when Supabase configuration is absent.
  if (!url || !key) {
    if (requiresAuth) {
      return denyUnauthenticated(request, supabaseResponse, true);
    }
    return supabaseResponse;
  }

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list, headers) => {
        list.forEach(({ name, value }) => request.cookies.set(name, value));
        supabaseResponse = NextResponse.next({ request });
        list.forEach(({ name, value, options }) =>
          supabaseResponse.cookies.set(name, value, options),
        );
        Object.entries(headers ?? {}).forEach(([k, v]) =>
          supabaseResponse.headers.set(k, v),
        );
      },
    },
  });

  // Do not run code between createServerClient and getClaims().
  const { data, error } = await supabase.auth.getClaims();
  if (error) {
    console.error("[proxy] getClaims error:", error.message);
  }
  const claimCheck = data
    ? validateVerifiedClaims(data.header, data.claims, url)
    : { ok: false as const, reason: "no_claims" };
  const hasUser = claimCheck.ok;

  if (requiresAuth && !hasUser) {
    return denyUnauthenticated(request, supabaseResponse, Boolean(error));
  }

  if (requiresAuth || pathname.startsWith("/account") || pathname.startsWith("/auth")) {
    supabaseResponse.headers.set("Cache-Control", "private, no-store");
  }
  if (pathname.startsWith("/auth")) {
    supabaseResponse.headers.set("Referrer-Policy", "no-referrer");
  }

  return supabaseResponse;
}
