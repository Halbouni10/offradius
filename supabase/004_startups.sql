-- Startups, which employees handle which startup, and which startup a login belongs to.
-- Run once in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.
-- (Requires 003_posts.sql to have been run first: it defines is_active_admin().)

create table if not exists public.startups (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(btrim(name)) between 1 and 80),
  status      text not null default 'active' check (status in ('active', 'paused', 'archived')),
  created_at  timestamptz not null default now()
);
create unique index if not exists startups_name_key on public.startups (lower(btrim(name)));

-- Which employees handle which startup (many-to-many).
create table if not exists public.employee_startups (
  employee_id uuid not null references auth.users(id) on delete cascade,
  startup_id  uuid not null references public.startups(id) on delete cascade,
  primary key (employee_id, startup_id)
);
create index if not exists employee_startups_startup_idx on public.employee_startups (startup_id);

-- Which startup a startup login belongs to (several logins can share one startup).
alter table public.profiles add column if not exists startup_id uuid references public.startups(id) on delete set null;

-- Single place that answers "may the logged-in person open this startup?"
create or replace function public.can_access_startup(sid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.active and (
      p.role = 'admin'
      or (p.role = 'startup' and p.startup_id = sid)
      or (p.role = 'employee' and exists (
            select 1 from public.employee_startups es
            where es.employee_id = p.id and es.startup_id = sid))
    )
  );
$$;
revoke all on function public.can_access_startup(uuid) from public, anon;
grant execute on function public.can_access_startup(uuid) to authenticated;

alter table public.startups enable row level security;
alter table public.employee_startups enable row level security;

drop policy if exists "see accessible startups" on public.startups;
drop policy if exists "see own assignments" on public.employee_startups;

-- Everyone reads only the startups they are allowed to open. Writes happen only through
-- the server (with the service key), so no write policies exist for logged-in users.
create policy "see accessible startups" on public.startups
  for select to authenticated using (public.can_access_startup(id));
create policy "see own assignments" on public.employee_startups
  for select to authenticated using (employee_id = auth.uid() or public.is_active_admin());
