-- Pulse feed: company posts (text, optional photo, optional link).
-- Run this once in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.
-- Everyone who is logged in and active can READ posts. Only active admins can write.

-- Small helpers the security rules use. They look at the profiles table, which only the
-- database itself is allowed to read here (security definer), never the browser.
create or replace function public.is_active_user()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and active);
$$;

create or replace function public.is_active_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and active and role = 'admin');
$$;

revoke all on function public.is_active_user() from public, anon;
revoke all on function public.is_active_admin() from public, anon;
grant execute on function public.is_active_user() to authenticated;
grant execute on function public.is_active_admin() to authenticated;

create table if not exists public.posts (
  id          uuid primary key default gen_random_uuid(),
  author_id   uuid references auth.users(id) on delete set null,
  body        text not null default '' check (char_length(body) <= 1000),
  link_url    text check (link_url is null or (char_length(link_url) <= 500 and link_url ~* '^https?://')),
  image_path  text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check (char_length(btrim(body)) > 0 or image_path is not null)
);

create index if not exists posts_created_at_idx on public.posts (created_at desc);

alter table public.posts enable row level security;

drop policy if exists "read posts" on public.posts;
drop policy if exists "admins insert posts" on public.posts;
drop policy if exists "admins update posts" on public.posts;
drop policy if exists "admins delete posts" on public.posts;

create policy "read posts"        on public.posts for select to authenticated using (public.is_active_user());
create policy "admins insert posts" on public.posts for insert to authenticated with check (public.is_active_admin());
create policy "admins update posts" on public.posts for update to authenticated using (public.is_active_admin()) with check (public.is_active_admin());
create policy "admins delete posts" on public.posts for delete to authenticated using (public.is_active_admin());

-- Private bucket for the photos (nobody can open a photo without a short-lived signed link).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('post-images', 'post-images', false, 5242880, array['image/jpeg','image/png','image/webp','image/gif'])
on conflict (id) do update
  set public = false, file_size_limit = 5242880,
      allowed_mime_types = array['image/jpeg','image/png','image/webp','image/gif'];

drop policy if exists "read post images" on storage.objects;
drop policy if exists "admins add post images" on storage.objects;
drop policy if exists "admins change post images" on storage.objects;
drop policy if exists "admins delete post images" on storage.objects;

create policy "read post images"          on storage.objects for select to authenticated
  using (bucket_id = 'post-images' and public.is_active_user());
create policy "admins add post images"    on storage.objects for insert to authenticated
  with check (bucket_id = 'post-images' and public.is_active_admin());
create policy "admins change post images" on storage.objects for update to authenticated
  using (bucket_id = 'post-images' and public.is_active_admin());
create policy "admins delete post images" on storage.objects for delete to authenticated
  using (bucket_id = 'post-images' and public.is_active_admin());
