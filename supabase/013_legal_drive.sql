-- Google Drive folders linked into the Legal archive.
-- Run once in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.
-- (Requires 007 and 012 to have been run first.)

create table if not exists public.legal_drive_links (
  id               uuid primary key default gen_random_uuid(),
  startup_id       uuid not null references public.startups(id) on delete cascade,
  -- where it appears: null = the top level of the archive, otherwise inside that folder
  folder_id        uuid references public.legal_folders(id) on delete cascade,
  drive_folder_id  text not null,
  name             text not null,
  created_by       uuid references auth.users(id) on delete set null,
  created_at       timestamptz not null default now()
);
create unique index if not exists legal_drive_links_unique
  on public.legal_drive_links (startup_id, coalesce(folder_id, '00000000-0000-0000-0000-000000000000'::uuid), drive_folder_id);

-- Locks can now be put on a Drive link too.
alter table public.legal_locks drop constraint if exists legal_locks_kind_check;
alter table public.legal_locks add constraint legal_locks_kind_check check (kind in ('file', 'folder', 'drive'));

-- Same rule as before, with an optional Drive link to check as well.
create or replace function public.legal_locked_for(p_user uuid, p_startup uuid, p_folder uuid, p_file uuid, p_link uuid default null)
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
        or (l.kind = 'drive' and l.target_id = p_link)
        or (l.kind = 'folder' and l.target_id in (select id from chain))
      )
      and (
        (p.role = 'startup' and l.hide_from_startup)
        or (p.role = 'employee' and l.allowed_employees is not null and not (p_user = any (l.allowed_employees)))
      )
  );
$$;
drop function if exists public.legal_locked_for(uuid, uuid, uuid, uuid);

alter table public.legal_drive_links enable row level security;
drop policy if exists "see drive links" on public.legal_drive_links;
create policy "see drive links" on public.legal_drive_links for select to authenticated
  using (
    public.can_access_startup(startup_id)
    and not public.legal_locked_for(auth.uid(), startup_id, folder_id, null, id)
  );
-- Links are added and removed only by the server after an admin check, so there are no write policies.
