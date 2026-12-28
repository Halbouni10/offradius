-- Comments on files in the Legal archive.
-- Run once in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.
-- (Requires 006 and 007 to have been run first.)

create table if not exists public.legal_comments (
  id                 uuid primary key default gen_random_uuid(),
  startup_id         uuid not null references public.startups(id) on delete cascade,
  file_id            uuid not null references public.legal_files(id) on delete cascade,
  body               text not null check (char_length(btrim(body)) between 1 and 2000),
  -- false = internal note (staff only), true = the startup can read it too
  visible_to_startup boolean not null default false,
  author_id          uuid references auth.users(id) on delete set null,
  author_name        text,
  author_role        text check (author_role in ('admin', 'employee')),
  created_at         timestamptz not null default now()
);
create index if not exists legal_comments_file_idx on public.legal_comments (file_id, created_at);
create index if not exists legal_comments_startup_idx on public.legal_comments (startup_id);

alter table public.legal_comments enable row level security;

drop policy if exists "see comments" on public.legal_comments;
drop policy if exists "add comments" on public.legal_comments;
drop policy if exists "delete comments" on public.legal_comments;

-- Staff on the startup (admins + assigned employees) see every comment.
-- The startup itself only sees the ones marked "visible to startup".
create policy "see comments" on public.legal_comments for select to authenticated
  using (
    public.can_manage_startup(startup_id)
    or (visible_to_startup and public.can_access_startup(startup_id))
  );

-- Only staff on the startup can write, and only as themselves.
create policy "add comments" on public.legal_comments for insert to authenticated
  with check (public.can_manage_startup(startup_id) and author_id = auth.uid());

-- Delete: your own comments, or any comment if you are an admin. Comments can't be edited.
create policy "delete comments" on public.legal_comments for delete to authenticated
  using (public.can_manage_startup(startup_id) and (author_id = auth.uid() or public.is_active_admin()));
