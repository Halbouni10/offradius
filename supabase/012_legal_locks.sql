-- Locking Legal files and folders: admins choose who may see them.
-- Run once in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.
-- (Requires 007 and 008 to have been run first.)
--
-- A lock can:
--   * limit a file/folder to admins plus chosen employees (allowed_employees empty = admins only,
--     null = every employee on the startup, as usual), and/or
--   * hide it from the startup (hide_from_startup).
-- A locked folder hides everything inside it. Admins can always see everything.

create table if not exists public.legal_locks (
  id                 uuid primary key default gen_random_uuid(),
  startup_id         uuid not null references public.startups(id) on delete cascade,
  kind               text not null check (kind in ('file', 'folder')),
  target_id          uuid not null,
  allowed_employees  uuid[],
  hide_from_startup  boolean not null default false,
  locked_by          uuid references auth.users(id) on delete set null,
  created_at         timestamptz not null default now(),
  unique (kind, target_id)
);
create index if not exists legal_locks_startup_idx on public.legal_locks (startup_id);

alter table public.legal_locks enable row level security;
drop policy if exists "admins see locks" on public.legal_locks;
create policy "admins see locks" on public.legal_locks for select to authenticated using (public.is_active_admin());
-- Locks are written only by the server after an admin check, so there are no write policies.

-- Is this file/folder hidden from this person? (p_folder = the folder it is in, or the folder itself)
create or replace function public.legal_locked_for(p_user uuid, p_startup uuid, p_folder uuid, p_file uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  with recursive chain(id, parent_id) as (
    select f.id, f.parent_id from public.legal_folders f where f.id = p_folder
    union all
    select f.id, f.parent_id from public.legal_folders f join chain c on f.id = c.parent_id
  )
  select exists (
    select 1
    from public.legal_locks l
    join public.profiles p on p.id = p_user
    where l.startup_id = p_startup
      and p.role <> 'admin'
      and (
        (l.kind = 'file' and l.target_id = p_file)
        or (l.kind = 'folder' and l.target_id in (select id from chain))
      )
      and (
        (p.role = 'startup' and l.hide_from_startup)
        or (p.role = 'employee' and l.allowed_employees is not null and not (p_user = any (l.allowed_employees)))
      )
  );
$$;

create or replace function public.legal_hidden(p_startup uuid, p_folder uuid, p_file uuid)
returns boolean
language sql stable security definer set search_path = public
as $$ select public.legal_locked_for(auth.uid(), p_startup, p_folder, p_file); $$;

-- Reading folders and files now also respects locks.
drop policy if exists "see folders" on public.legal_folders;
create policy "see folders" on public.legal_folders for select to authenticated
  using (public.can_access_startup(startup_id) and not public.legal_hidden(startup_id, id, null));

drop policy if exists "see files" on public.legal_files;
create policy "see files" on public.legal_files for select to authenticated
  using (public.can_access_startup(startup_id) and not public.legal_hidden(startup_id, folder_id, id));

-- Comments follow their file: if you can't see the file you can't see its comments.
drop policy if exists "see comments" on public.legal_comments;
create policy "see comments" on public.legal_comments for select to authenticated
  using (
    (public.can_manage_startup(startup_id) or (visible_to_startup and public.can_access_startup(startup_id)))
    and exists (select 1 from public.legal_files f where f.id = file_id)
  );
