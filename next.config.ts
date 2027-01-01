import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV === "development";

function getR2ImageOrigin(): string {
  const raw = process.env.R2_PUBLIC_IMAGES_URL;
  if (!raw || /[\u0000-\u001f\u007f\s;]/.test(raw)) return "";
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === "https:" ? ` ${parsed.origin}` : "";
  } catch {
    return "";
  }
}

const r2ImageOrigin = getR2ImageOrigin();

// Static-compatible restrictive CSP preserving Next.js prerendering & ISR.
// Restricts scripts, connections, images, objects, frames, forms, and base URI.
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: https://*.r2.dev${r2ImageOrigin} https://*.supabase.co`,
  "font-src 'self' data:",
  "connect-src 'self' https://*.supabase.co wss://*.supabase.co",
  "frame-src https://maps.google.com https://www.google.com",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=()",
  },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: securityHeaders,
      },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
