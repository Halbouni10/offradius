-- Adds usernames to an existing database (one that already ran the first schema.sql).
-- Run once in Supabase dashboard -> SQL Editor. Safe to run again.

alter table public.profiles add column if not exists username text;

alter table public.profiles drop constraint if exists profiles_username_format;
alter table public.profiles
  add constraint profiles_username_format check (username ~ '^[a-z0-9._-]{3,32}$');

create unique index if not exists profiles_username_key on public.profiles (username);

-- Make the admin account: replace ADMIN_EMAIL_HERE with the email of the admin user you
-- created under Authentication -> Users. It creates the profile if it is missing, or
-- updates it if it already exists.
insert into public.profiles (id, email, full_name, role, username)
select id, email, 'Admin', 'admin', 'admin'
from auth.users
where email = 'ADMIN_EMAIL_HERE'
on conflict (id) do update
  set username = 'admin', role = 'admin', active = true;
