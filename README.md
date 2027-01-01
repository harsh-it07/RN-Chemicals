# R.N. Chemicals — Wholesale Catalog, Quote & Order Platform

A wholesale housekeeping and chemical supplies storefront, GST bill/receipt generator, and admin inventory & order management platform built for **R.N. Chemicals (R.N. Enterprises, Jaipur)**.

## Features

- **Public Catalog (`/products`, `/products/[id]`):**
  - `251` seeded wholesale items across `8` categories and two price lists (**Pratap Nagar** & **Sitapura**).
  - Bilingual English/Hindi search, category filters, saved items, and recent searches.
  - Inline quantity steppers (`1..10,000`) and optional customer target rate (`₹`) with live GST estimate.
- **Quote-to-Bill & Direct WhatsApp Order Flow:**
  - Submitting a quote executes `public.submit_quote()`, re-fetches the authoritative server-saved quote/line totals, and opens WhatsApp directly to the owner's number (**`94146 95652`**) with a complete itemized GST bill (CGST/SGST split, grand total, amount in words in INR).
  - Includes an inline Bill Summary, **Copy Bill**, and a printable A4 GST **Bill / Receipt** (`Print / Save PDF`).
  - *Note:* Opening `wa.me` pre-fills the message so the customer taps **Send**; silent background delivery requires a separate WhatsApp Business Cloud API integration.
- **Customer Account (`/account`):**
  - Email/password login, signup, magic link, **Forgot password** / password reset (`/account?mode=reset`), and optional **TOTP Two-Factor Authentication (2FA)**.
  - **My quotes** tracks order stages (`Pending → Negotiating → Finalized → Accepted → Dispatched`), allows accepting/declining finalized quotes, printing receipts, and resending bills on WhatsApp.
- **Admin Dashboard (`/admin`):**
  - Order history buckets, search/date/sort filters, live negotiated rate updates, strict status transitions, printable A4 GST receipts, WhatsApp Customer / Forward / Copy actions, private internal notes, and CSV export.
  - Full inventory management with stock filters, inline stock steppers (`0..1,000,000` or untracked), visibility toggles, category creation, server-verified product photo uploads (`POST /api/admin/upload-image`), and CSV export.
  - Atomic, idempotent inventory deduction (`deduct_quote_stock`) for accepted/dispatched orders and cancellation restocking (`restock_quote_stock`).
  - Customer inquiry inbox (`/contact` messages) with WhatsApp/Call/Email actions.

## Tech Stack

- **Frontend / Server:** Next.js `16.5.2` (App Router, Turbopack), React `19.3.1`, TypeScript `5`, Tailwind CSS `v4`, Radix UI, Framer Motion
- **Backend / Database:** Supabase (Postgres 17, Auth with `ES256` asymmetric JWKS, PostgREST) via `@supabase/ssr` `0.12.7` and `@supabase/supabase-js` `2.121.0`
- **Media & PDFs:** Cloudinary Free (signed SHA-256 REST uploads for admin product photos, zero extra SDK), `pdf-lib` (on-the-fly in-memory A4 GST PDF bills; `0 bytes` stored on Supabase or public CDNs)
- **CLI:** Supabase CLI `3.8.0` (`devDependencies`)

## Local Setup

1. **Install dependencies**
   ```bash
   npm install
   ```

2. **Configure environment variables**
   Copy `.env.example` to `.env.local` and fill in your Supabase project details (never commit `.env.local` or put secret/service-role keys behind `NEXT_PUBLIC_*`):
   ```env
   NEXT_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<publishable-key>
   NEXT_PUBLIC_CONTACT_EMAIL= # optional

   # Cloudinary Free (server-only — never prefix with NEXT_PUBLIC_)
   CLOUDINARY_CLOUD_NAME=<cloud-name>
   CLOUDINARY_API_KEY=<api-key>
   CLOUDINARY_API_SECRET=<api-secret>
   ```
   Optional production environment variables:
   - `NEXT_PUBLIC_SITE_URL` — canonical HTTPS origin used for auth callbacks and CSRF `Origin` validation.
   - `TRUSTED_PROXY=true` — enable only when deployed behind a trusted reverse proxy so `x-real-ip` / rightmost `x-forwarded-for` is used for `/auth/callback` rate limiting.

3. **Run the development server**
   ```bash
   npm run dev   # http://localhost:3000
   ```

## Database & Supabase Setup

Link your Supabase project (`npx supabase login`, then `npx supabase link --project-ref <project-ref>`), preview changes first, and push migrations + seed + config:

```bash
npx supabase db push --dry-run --remote
npx supabase db push --include-seed --remote   # new project (omit --include-seed if already seeded)
npx supabase config diff
npx supabase config push
```

Applied migrations (in order under `supabase/migrations/`):
1. `0001_schema.sql` — core tables, RLS, triggers, RPCs, `product-images` bucket
2. `0002_allow_product_delete.sql` — allows deleting products without breaking historical `quote_items`
3. `20261231095727_access_control_hardening.sql` — explicit `TO anon`/`TO authenticated` RLS policies, `search_path = ""`, RPC revocations
4. `20261231102000_pricing_transaction_integrity.sql` — finite `CHECK` bounds (`NaN` guard), per-line rounding `compute_quote_total()`, immutable order snapshots, status state machine
5. `20261231110000_quantity_inventory_integrity.sql` — strict numeric JSON validation in `submit_quote()`, unique `(quote_id, product_id)` index, `products` bounds, atomic `deduct_quote_stock()` & `restock_quote_stock()`
6. `20261231120000_profile_role_hardening.sql` — `profiles` length limits, sanitized `handle_new_user()`, `protect_profile_integrity()` trigger
7. `20261231130000_url_and_email_constraints.sql` — strict `contact_messages.email` and `products.image_url` constraints

To promote an owner account to admin, create the user under **Authentication → Users** in the Supabase Dashboard, then run in the SQL Editor:
```sql
update public.profiles
set role = 'admin'
where id = (select id from auth.users where email = 'OWNER_EMAIL');
```

## Security Architecture

- **No `service_role` key** is used anywhere in the application; all access uses the user's JWT bounded by Postgres RLS, column-level grants, `CHECK` constraints, and triggers.
- **Deny-by-default routing (`lib/supabase/proxy.ts`, `lib/supabase/auth.ts`):** Unlisted routes redirect to `/account` (`307`) or return `401 JSON` on `/api/*`. JWTs are verified against Supabase's `ES256` JWKS plus explicit `alg`, `typ`, `iss`, `aud`, `role`, `sub`, `exp`, `nbf`, and `iat` checks (`lib/supabase/jwt.ts`).
- **Admin & MFA enforcement (`lib/supabase/authz.ts`):** Server routes verify `db.auth.getUser()`, `profiles.role === 'admin'`, and `aal2` whenever the admin has TOTP 2FA enrolled.
- **Upload hardening (`POST /api/admin/upload-image`):** Checks `Origin` / `Sec-Fetch-Site` (CSRF), admin + MFA, per-admin rate limit (`10/min`), pre-body `Content-Length` (`<= 2 MiB + 64 KiB`), concurrency cap (`4`), `15s` timeouts, binary magic bytes (JPEG/PNG/WebP), and SHA-256 signed uploads to Cloudinary (`rn-chemicals/products`, server-generated UUID `public_id`, `overwrite: false`, strict `res.cloudinary.com/<cloudName>/image/upload/` response validation). Never falls back to Supabase Storage.
- **PDF bill generation (`GET /api/quotes/[id]/pdf`):** Authenticates caller (`getUser()`), enforces RLS ownership/admin role, rate-limits (`20/min`), and generates A4 GST invoices in memory (`private, no-store`, `nosniff`) so customer PII is never stored on a public CDN.
- **Browser hardening (`next.config.ts`):** Restrictive `Content-Security-Policy` (preserving static/ISR rendering), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Cross-Origin-Opener-Policy`, `Cross-Origin-Resource-Policy`, `Permissions-Policy`, and `poweredByHeader: false`.
- **Auth config (`supabase/config.jsonc`):** `minimum_password_length: 8`, `email.enable_confirmations: true`, `email.otp_length: 8`, `email.otp_expiry: 600` (10 min), `email.secure_password_change: true`, refresh-token rotation enabled, `oauth_server.enabled: false`, and Auth rate limits (`15`/5 min sign-in/up, `10`/5 min verify).

## Verification & Testing

Run local checks (keep `npm run dev` or `npm run start` running at `http://localhost:3000` for live HTTP assertions):

```bash
npm run test:authz           # Access control, deny-by-default proxy, anonymous REST/RPC denial
npm run test:auth            # Auth callback single-flow, replay rejection, recovery & role hygiene
npm run test:tx              # Per-line GST rounding, CGST/SGST split, state machine
npm run test:qty             # Strict integer quantity, stock, rate, and cart sanitization bounds
npm run test:urls            # mailto:/tel:/image_url safety validators
npm run test:cloudinary      # Cloudinary cloud name, SHA-256 signature, URL & security checks
npm run test:inj             # XSS/SQLi/FormData static scan, upload magic bytes, CSP/COOP/CORP/CSRF
npm run test:jwt             # ES256 JWT allowlist & claims, limiter, concurrency, timeout, RNG check
npm run scan:secrets         # Scan source, config, CI, migrations, tests, and .next build
npm run scan:secrets:history # Also scan all git commits (redacted output only)
npm audit --omit=dev         # Check production dependencies
npx tsc --noEmit && npm run lint && npm run build
```

Rollback-safe live SQL suites (`BEGIN ... ROLLBACK`, leaving zero test data behind):
```bash
npx supabase db query --remote --file tests/role-authz.test.sql
npx supabase db query --remote --file tests/rls-isolation.test.sql
npx supabase db query --remote --file tests/transaction-integrity.test.sql
npx supabase db query --remote --file tests/quantity-integrity.test.sql
npx supabase db query --remote --file tests/url-constraints.test.sql
```

## Production Deployment Checklist

- Set **`NEXT_PUBLIC_SITE_URL`** to your live HTTPS domain and configure matching **Site URL** / **Additional Redirect URLs** in Supabase Auth.
- Add **`CLOUDINARY_CLOUD_NAME`**, **`CLOUDINARY_API_KEY`**, and **`CLOUDINARY_API_SECRET`** as server-only **Secret** env vars (Production/Preview) for admin product photo uploads.
- Keep **`vercel.json`** region set near your Supabase region (`dub1` for `eu-west-1`) so dynamic/Auth/API requests avoid cross-continent roundtrips while ISR pages (`/`, `/products`) serve from the nearest edge CDN.
- Configure a **custom SMTP provider** in Supabase Auth (built-in email sending is tightly rate-limited for testing).
- Enable **Leaked Password Protection** in the Supabase Auth dashboard (if available on your plan).
- Terminate **TLS / HTTP/2** with **HSTS** (`Strict-Transport-Security`) and configure **distributed edge/WAF rate limiting** (or swap `lib/rate-limit.ts` to Redis/Upstash) for multi-instance hosting.
- Add async antivirus scanning if uploads are ever opened to non-admin users.
