-- Startup logos + "must change password at first sign-in".
-- Run once in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.
-- (Requires 003_posts.sql and 004_startups.sql to have been run first.)

alter table public.startups add column if not exists logo_path text;
alter table public.profiles add column if not exists must_change_password boolean not null default false;

-- Private bucket for startup logos (shown through short-lived signed links).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('startup-logos', 'startup-logos', false, 2097152, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update
  set public = false, file_size_limit = 2097152,
      allowed_mime_types = array['image/jpeg','image/png','image/webp'];

drop policy if exists "read startup logos" on storage.objects;
create policy "read startup logos" on storage.objects for select to authenticated
  using (bucket_id = 'startup-logos' and public.is_active_user());
-- Uploads happen only through the server (service key), so there are no write policies.
