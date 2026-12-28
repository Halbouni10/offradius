-- Equity & Milestones: phases with tasks, a progress bar per phase, and a staff-only equity number.
-- Run once in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.
-- (Requires 003 to 006 to have been run first.)

create table if not exists public.milestone_phases (
  id                 uuid primary key default gen_random_uuid(),
  startup_id         uuid not null references public.startups(id) on delete cascade,
  position           integer not null default 0,
  name               text not null check (char_length(btrim(name)) between 1 and 80),
  description        text check (description is null or char_length(description) <= 500),
  -- When the equity number is expected from the startup for this phase.
  due_date           date,
  -- Set when staff confirm the phase (after receiving the equity number).
  confirmed_at       timestamptz,
  confirmed_by_name  text,
  -- When the "all tasks done" message went out, so it is only sent once per completion.
  ready_notified_at  timestamptz,
  created_by         uuid references auth.users(id) on delete set null,
  created_at         timestamptz not null default now()
);
create index if not exists milestone_phases_startup_idx on public.milestone_phases (startup_id, position);

create table if not exists public.milestone_tasks (
  id            uuid primary key default gen_random_uuid(),
  phase_id      uuid not null references public.milestone_phases(id) on delete cascade,
  startup_id    uuid not null references public.startups(id) on delete cascade,
  position      integer not null default 0,
  title         text not null check (char_length(btrim(title)) between 1 and 140),
  due_date      date,
  done          boolean not null default false,
  done_at       timestamptz,
  done_by_name  text,
  created_at    timestamptz not null default now()
);
create index if not exists milestone_tasks_phase_idx on public.milestone_tasks (phase_id, position);

-- The equity number lives in its own table so the startup can never read it:
-- only admins and the employees assigned to the startup can.
create table if not exists public.milestone_equity (
  phase_id     uuid primary key references public.milestone_phases(id) on delete cascade,
  startup_id   uuid not null references public.startups(id) on delete cascade,
  -- The equity as a percentage, e.g. 10 means 10%.
  value        numeric(7, 4) not null check (value >= 0 and value <= 100),
  note         text check (note is null or char_length(note) <= 500),
  entered_by   text,
  entered_at   timestamptz not null default now()
);

alter table public.milestone_phases enable row level security;
alter table public.milestone_tasks enable row level security;
alter table public.milestone_equity enable row level security;

drop policy if exists "see milestone phases" on public.milestone_phases;
drop policy if exists "see milestone tasks" on public.milestone_tasks;
drop policy if exists "see milestone equity" on public.milestone_equity;

-- Everyone who may open the startup sees phases and tasks. Everything is written by the server only.
create policy "see milestone phases" on public.milestone_phases for select to authenticated using (public.can_access_startup(startup_id));
create policy "see milestone tasks" on public.milestone_tasks for select to authenticated using (public.can_access_startup(startup_id));
create policy "see milestone equity" on public.milestone_equity for select to authenticated using (public.can_manage_startup(startup_id));
