# Offradius Portal (skeleton + login)

Next.js 15 (App Router) + Supabase (free Postgres, auth and file storage).

## What works now
- Login at `/login?type=member` (admin/employee) and `/login?type=startup`
- Role comes from the database (`profiles` table), never from the browser
- Logged-out visitors are redirected to `/login`; logged-in users to `/dashboard`
- Role-aware sidebar tabs (`lib/nav.ts`) and page guards (`requireRole`)
- No signup page and no signup code path

## One-time setup

1. Create a free project at https://supabase.com
2. **Authentication -> Sign In / Providers -> Email**: turn OFF "Allow new users to sign up".
   This is what makes the system invite-only.
3. **SQL Editor**: paste and run `supabase/schema.sql`
4. **Authentication -> Users -> Add user**: create the admin (tick "Auto Confirm User").
   Then run the commented `insert into public.profiles ...` block at the bottom of
   `schema.sql` with the admin's email.
5. Copy `.env.example` to `.env.local` and paste the URL and anon key
   (Project Settings -> API).
6. Run:

```bash
npm install
npm run dev
```

Open http://localhost:3000/login?type=member

## Connecting the Framer button
Point the two options of the login button at:
- Member / employee: `https://YOUR-PORTAL-DOMAIN/login?type=member`
- Startup: `https://YOUR-PORTAL-DOMAIN/login?type=startup`

## Adding a tab later
1. Add a line to `lib/nav.ts` with the roles that may see it
2. Create the page and call `await requireRole([...])` at the top

## Next building blocks
1. Admin: create employee accounts / invite startups (server-side, uses the service role key)
2. Password reset and invite-link flow
3. File area (Supabase Storage + storage policies)
4. 2FA for admin, login rate limiting
