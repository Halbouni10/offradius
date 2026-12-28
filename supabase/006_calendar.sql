-- Calendar: meetings, events and deadlines for each startup.
-- Run once in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.
-- (Requires 003, 004 and 005 to have been run first.)

-- Who may ADD / EDIT / DELETE for a startup: active admins, and active employees assigned to it.
-- (Startups can see their own events but not change them.)
create or replace function public.can_manage_startup(sid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.active and (
      p.role = 'admin'
      or (p.role = 'employee' and exists (
            select 1 from public.employee_startups es
            where es.employee_id = p.id and es.startup_id = sid))
    )
  );
$$;
revoke all on function public.can_manage_startup(uuid) from public, anon;
grant execute on function public.can_manage_startup(uuid) to authenticated;

create table if not exists public.calendar_events (
  id          uuid primary key default gen_random_uuid(),
  startup_id  uuid not null references public.startups(id) on delete cascade,
  title       text not null check (char_length(btrim(title)) between 1 and 120),
  kind        text not null default 'meeting' check (kind in ('meeting', 'event', 'deadline', 'other')),
  starts_at   timestamptz not null,
  ends_at     timestamptz,
  all_day     boolean not null default false,
  location    text check (location is null or char_length(location) <= 300),
  notes       text check (notes is null or char_length(notes) <= 2000),
  created_by  uuid references auth.users(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check (ends_at is null or ends_at >= starts_at)
);
create index if not exists calendar_events_startup_time_idx on public.calendar_events (startup_id, starts_at);

alter table public.calendar_events enable row level security;

drop policy if exists "see events" on public.calendar_events;
drop policy if exists "add events" on public.calendar_events;
drop policy if exists "change events" on public.calendar_events;
drop policy if exists "remove events" on public.calendar_events;

create policy "see events"    on public.calendar_events for select to authenticated using (public.can_access_startup(startup_id));
create policy "add events"    on public.calendar_events for insert to authenticated with check (public.can_manage_startup(startup_id));
create policy "change events" on public.calendar_events for update to authenticated
  using (public.can_manage_startup(startup_id)) with check (public.can_manage_startup(startup_id));
create policy "remove events" on public.calendar_events for delete to authenticated using (public.can_manage_startup(startup_id));
