-- Tasks & Requests: a startup asks Offradius for something; staff handle it as a task.
-- Run once in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.
-- (Requires 003 to 009 to have been run first.)

create table if not exists public.requests (
  id               uuid primary key default gen_random_uuid(),
  startup_id       uuid not null references public.startups(id) on delete cascade,
  title            text not null check (char_length(btrim(title)) between 1 and 120),
  -- The wording the startup used, kept so staff can see it after renaming the request.
  original_title   text not null,
  description      text check (description is null or char_length(description) <= 4000),
  priority         text not null default 'normal' check (priority in ('normal', 'urgent')),
  status           text not null default 'new' check (status in ('new', 'accepted', 'in_progress', 'done', 'declined')),
  decline_reason   text check (decline_reason is null or char_length(decline_reason) <= 1000),
  assigned_to      uuid references auth.users(id) on delete set null,
  assigned_name    text,
  created_by       uuid references auth.users(id) on delete set null,
  created_by_name  text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index if not exists requests_startup_idx on public.requests (startup_id, status, created_at desc);

create table if not exists public.request_files (
  id            uuid primary key default gen_random_uuid(),
  request_id    uuid not null references public.requests(id) on delete cascade,
  startup_id    uuid not null references public.startups(id) on delete cascade,
  file_name     text not null check (char_length(btrim(file_name)) between 1 and 200),
  storage_path  text not null unique,
  size_bytes    bigint not null default 0,
  uploaded_by   uuid references auth.users(id) on delete set null,
  uploader_name text,
  created_at    timestamptz not null default now()
);
create index if not exists request_files_request_idx on public.request_files (request_id);

create table if not exists public.request_comments (
  id           uuid primary key default gen_random_uuid(),
  request_id   uuid not null references public.requests(id) on delete cascade,
  startup_id   uuid not null references public.startups(id) on delete cascade,
  body         text not null check (char_length(btrim(body)) between 1 and 2000),
  author_id    uuid references auth.users(id) on delete set null,
  author_name  text,
  author_role  text check (author_role in ('admin', 'employee', 'startup')),
  created_at   timestamptz not null default now()
);
create index if not exists request_comments_request_idx on public.request_comments (request_id, created_at);

alter table public.requests enable row level security;
alter table public.request_files enable row level security;
alter table public.request_comments enable row level security;

drop policy if exists "see requests" on public.requests;
drop policy if exists "see request files" on public.request_files;
drop policy if exists "see request comments" on public.request_comments;
drop policy if exists "add request comments" on public.request_comments;
drop policy if exists "delete request comments" on public.request_comments;

-- Everyone who may open the startup can read. Requests and files are written only by the server.
create policy "see requests" on public.requests for select to authenticated using (public.can_access_startup(startup_id));
create policy "see request files" on public.request_files for select to authenticated using (public.can_access_startup(startup_id));
create policy "see request comments" on public.request_comments for select to authenticated using (public.can_access_startup(startup_id));
create policy "add request comments" on public.request_comments for insert to authenticated
  with check (public.can_access_startup(startup_id) and author_id = auth.uid());
create policy "delete request comments" on public.request_comments for delete to authenticated
  using (public.can_access_startup(startup_id) and (author_id = auth.uid() or public.is_active_admin()));

-- Private bucket for attachments (opened through short-lived signed links, up to 25 MB each)
insert into storage.buckets (id, name, public, file_size_limit)
values ('request-files', 'request-files', false, 26214400)
on conflict (id) do update set public = false, file_size_limit = 26214400;
