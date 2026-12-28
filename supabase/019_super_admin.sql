-- Super admins: admins with extra reach (for now: only they see the Analytics tab).
-- Run once in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.
--
-- A super admin is still an "admin" everywhere else, so nothing that admins do today changes.
-- The flag cannot be set from the browser (profiles has no update policy); only this SQL
-- or server code with the service key can change it.

alter table public.profiles add column if not exists is_super boolean not null default false;

do $$ begin
  alter table public.profiles add constraint profiles_super_is_admin check (not is_super or role = 'admin');
exception when duplicate_object then null; end $$;

-- Make your own account the first super admin: create it in the portal as an Admin first
-- (Manage employees -> Add), then put its username below and run this once.
-- After that, super admins can create more super admins from Manage employees.
--
-- update public.profiles set is_super = true where role = 'admin' and username = 'YOUR_USERNAME';
