-- News feed: emoji reactions and comments on posts.
-- Run once in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.
-- (Requires 003_posts.sql to have been run first.)
--
-- Everyone who is signed in and active (admins, employees and startups) can read, react and comment.
-- You can only add or remove your own reaction. Comments can be deleted by their author or by an admin.

create table if not exists public.post_reactions (
  post_id     uuid not null references public.posts(id) on delete cascade,
  user_id     uuid not null references auth.users(id) on delete cascade,
  reaction    text not null check (reaction in ('like', 'love', 'celebrate', 'clap')),
  created_at  timestamptz not null default now(),
  primary key (post_id, user_id, reaction)
);

create table if not exists public.post_comments (
  id           uuid primary key default gen_random_uuid(),
  post_id      uuid not null references public.posts(id) on delete cascade,
  author_id    uuid references auth.users(id) on delete set null,
  author_name  text,
  author_role  text check (author_role in ('admin', 'employee', 'startup')),
  body         text not null check (char_length(btrim(body)) between 1 and 500),
  created_at   timestamptz not null default now()
);
create index if not exists post_comments_post_idx on public.post_comments (post_id, created_at);

alter table public.post_reactions enable row level security;
alter table public.post_comments enable row level security;

drop policy if exists "read reactions" on public.post_reactions;
drop policy if exists "add own reaction" on public.post_reactions;
drop policy if exists "remove own reaction" on public.post_reactions;
drop policy if exists "read post comments" on public.post_comments;
drop policy if exists "add post comment" on public.post_comments;
drop policy if exists "delete post comment" on public.post_comments;

create policy "read reactions" on public.post_reactions for select to authenticated using (public.is_active_user());
create policy "add own reaction" on public.post_reactions for insert to authenticated
  with check (public.is_active_user() and user_id = auth.uid());
create policy "remove own reaction" on public.post_reactions for delete to authenticated
  using (user_id = auth.uid());

create policy "read post comments" on public.post_comments for select to authenticated using (public.is_active_user());
create policy "add post comment" on public.post_comments for insert to authenticated
  with check (public.is_active_user() and author_id = auth.uid());
create policy "delete post comment" on public.post_comments for delete to authenticated
  using (author_id = auth.uid() or public.is_active_admin());
