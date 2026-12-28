-- Legal archive (folders + files per startup), removal requests, and in-app notifications.
-- Run once in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.
-- (Requires 003, 004, 005 and 006 to have been run first.)

-- ---------------------------------------------------------------------------------------------
-- Folders (can be nested; parent_id null = top level of the startup's archive)
-- ---------------------------------------------------------------------------------------------
create table if not exists public.legal_folders (
  id               uuid primary key default gen_random_uuid(),
  startup_id       uuid not null references public.startups(id) on delete cascade,
  parent_id        uuid references public.legal_folders(id) on delete cascade,
  name             text not null check (char_length(btrim(name)) between 1 and 80),
  created_by       uuid references auth.users(id) on delete set null,
  created_by_name  text,
  created_at       timestamptz not null default now()
);
create unique index if not exists legal_folders_unique_name
  on public.legal_folders (startup_id, coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(btrim(name)));
create index if not exists legal_folders_startup_idx on public.legal_folders (startup_id);

-- ---------------------------------------------------------------------------------------------
-- Files (the bytes live in the private Storage bucket "legal-files"; this row describes them)
-- ---------------------------------------------------------------------------------------------
create table if not exists public.legal_files (
  id             uuid primary key default gen_random_uuid(),
  startup_id     uuid not null references public.startups(id) on delete cascade,
  folder_id      uuid references public.legal_folders(id) on delete cascade,
  name           text not null check (char_length(btrim(name)) between 1 and 200),
  storage_path   text not null unique,
  size_bytes     bigint not null default 0 check (size_bytes >= 0),
  mime_type      text,
  uploaded_by    uuid references auth.users(id) on delete set null,
  uploader_name  text,
  uploader_role  text check (uploader_role in ('admin', 'employee', 'startup')),
  created_at     timestamptz not null default now()
);
create index if not exists legal_files_startup_folder_idx on public.legal_files (startup_id, folder_id);

-- ---------------------------------------------------------------------------------------------
-- "Please remove this" requests from employees / startups, decided by an admin
-- ---------------------------------------------------------------------------------------------
create table if not exists public.legal_removal_requests (
  id                 uuid primary key default gen_random_uuid(),
  startup_id         uuid not null references public.startups(id) on delete cascade,
  kind               text not null check (kind in ('file', 'folder')),
  target_id          uuid not null,
  target_name        text not null,
  requested_by       uuid references auth.users(id) on delete set null,
  requested_by_name  text,
  status             text not null default 'pending' check (status in ('pending', 'approved', 'declined')),
  decided_by         uuid references auth.users(id) on delete set null,
  decided_at         timestamptz,
  created_at         timestamptz not null default now()
);
-- Only one open request per file/folder.
create unique index if not exists legal_removal_one_pending
  on public.legal_removal_requests (kind, target_id) where status = 'pending';
create index if not exists legal_removal_startup_idx on public.legal_removal_requests (startup_id, status);

-- ---------------------------------------------------------------------------------------------
-- Notifications (one row per person who should be told)
-- ---------------------------------------------------------------------------------------------
create table if not exists public.notifications (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  startup_id  uuid references public.startups(id) on delete cascade,
  type        text not null,
  title       text not null,
  body        text,
  link        text,
  read_at     timestamptz,
  created_at  timestamptz not null default now()
);
create index if not exists notifications_user_idx on public.notifications (user_id, created_at desc);

-- ---------------------------------------------------------------------------------------------
-- Row Level Security
--   Reading: anyone who may open the startup. Adding folders/files: the same people (the startup,
--   its employees and admins). Deleting and deciding requests happen only through the server
--   after an admin check, so there are no delete policies for logged-in users.
-- ---------------------------------------------------------------------------------------------
alter table public.legal_folders enable row level security;
alter table public.legal_files enable row level security;
alter table public.legal_removal_requests enable row level security;
alter table public.notifications enable row level security;

drop policy if exists "see folders" on public.legal_folders;
drop policy if exists "add folders" on public.legal_folders;
drop policy if exists "see files" on public.legal_files;
drop policy if exists "add files" on public.legal_files;
drop policy if exists "see removal requests" on public.legal_removal_requests;
drop policy if exists "see own notifications" on public.notifications;
drop policy if exists "update own notifications" on public.notifications;

create policy "see folders" on public.legal_folders for select to authenticated using (public.can_access_startup(startup_id));
create policy "add folders" on public.legal_folders for insert to authenticated
  with check (public.can_access_startup(startup_id) and created_by = auth.uid());

create policy "see files" on public.legal_files for select to authenticated using (public.can_access_startup(startup_id));
create policy "add files" on public.legal_files for insert to authenticated
  with check (public.can_access_startup(startup_id) and uploaded_by = auth.uid());

create policy "see removal requests" on public.legal_removal_requests for select to authenticated
  using (public.can_access_startup(startup_id));

create policy "see own notifications" on public.notifications for select to authenticated using (user_id = auth.uid());
create policy "update own notifications" on public.notifications for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ---------------------------------------------------------------------------------------------
-- Private bucket for the archive (opened through short-lived signed links, up to 50 MB per file)
-- ---------------------------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit)
values ('legal-files', 'legal-files', false, 52428800)
on conflict (id) do update set public = false, file_size_limit = 52428800;
-- Uploads and downloads go through signed links created by the server, so no storage policies are needed.
