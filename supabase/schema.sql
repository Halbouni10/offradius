-- Fresh setup. Run once in Supabase dashboard -> SQL Editor.
-- (If you already ran the older version of this file, run 002_username.sql instead.)

-- 1) Roles
create type public.user_role as enum ('admin', 'employee', 'startup');

-- 2) One profile row per auth user. The role lives HERE, on the server side,
--    never in anything the browser can change.
create table public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  username   text not null,
  email      text not null,
  full_name  text,
  role       public.user_role not null,
  active     boolean not null default true,
  created_at timestamptz not null default now(),
  constraint profiles_username_format check (username ~ '^[a-z0-9._-]{3,32}$')
);

-- usernames are unique (they are stored in lowercase)
create unique index profiles_username_key on public.profiles (username);

-- 3) Row Level Security: a logged-in user can read only their own profile.
--    There is deliberately NO insert/update/delete policy, so nobody can
--    create or promote accounts from the browser. Admin tools will use
--    server-side code later.
alter table public.profiles enable row level security;

create policy "read own profile"
  on public.profiles for select
  to authenticated
  using (id = auth.uid());

-- 4) FIRST ADMIN (do this after creating the user in
--    Authentication -> Users -> Add user, with "Auto Confirm" ticked):
--
-- insert into public.profiles (id, email, full_name, role, username)
-- select id, email, 'Admin', 'admin', 'admin'
-- from auth.users
-- where email = 'ADMIN_EMAIL_HERE';
