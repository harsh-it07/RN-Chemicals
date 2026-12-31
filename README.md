# R.N. Chemicals: Quote & Negotiation Platform (Phases 1 to 5)

## Database (use a new Supabase project)
1. SQL Editor: run `supabase/migrations/0001_schema.sql`, then `supabase/seed.sql`, then `supabase/migrations/0002_allow_product_delete.sql`.
2. Authentication > Users > Add user (the owner's email and a password).
3. Make that user admin in the SQL Editor:
   `update profiles set role='admin' where id=(select id from auth.users where email='OWNER_EMAIL');`

## App
    npm install
    cp .env.example .env.local   # project URL and publishable key
    npm run dev                  # http://localhost:3000

Deploy: push to GitHub, import into Vercel, add the same two variables.

## Login (Supabase dashboard)
- Authentication > URL Configuration: set the Site URL, and add `http://localhost:3000/**` and `https://YOUR-SITE.vercel.app/**` as redirect URLs.
- The built-in email sender is for testing and tightly limited. Add your own SMTP before launch.
