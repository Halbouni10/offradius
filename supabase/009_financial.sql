-- Financial tab: the four monthly documents each startup hands in, deadlines, and comments.
-- Run once in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.
-- (Requires 003 to 008 to have been run first.)

-- ---------------------------------------------------------------------------------------------
-- One row per startup + month + document type (the file currently handed in for that slot)
-- ---------------------------------------------------------------------------------------------
create table if not exists public.financial_documents (
  id                uuid primary key default gen_random_uuid(),
  startup_id        uuid not null references public.startups(id) on delete cascade,
  month             date not null check (month = date_trunc('month', month)::date),  -- always the 1st
  doc_type          text not null check (doc_type in ('financial_report', 'income_statement', 'cash_flow', 'balance_sheet')),
  status            text not null default 'submitted' check (status in ('submitted', 'approved', 'needs_fix')),
  file_name         text not null check (char_length(btrim(file_name)) between 1 and 200),
  storage_path      text not null unique,
  size_bytes        bigint not null default 0 check (size_bytes >= 0),
  mime_type         text,
  uploaded_by       uuid references auth.users(id) on delete set null,
  uploader_name     text,
  uploader_role     text check (uploader_role in ('admin', 'employee', 'startup')),
  submitted_at      timestamptz not null default now(),
  reviewed_by       uuid references auth.users(id) on delete set null,
  reviewed_by_name  text,
  reviewed_at       timestamptz,
  review_note       text check (review_note is null or char_length(review_note) <= 1000),
  created_at        timestamptz not null default now(),
  unique (startup_id, month, doc_type)
);
create index if not exists financial_documents_startup_idx on public.financial_documents (startup_id, month);

-- ---------------------------------------------------------------------------------------------
-- Deadline for a startup's month. No row = the default (the 10th of the following month).
-- ---------------------------------------------------------------------------------------------
create table if not exists public.financial_deadlines (
  startup_id  uuid not null references public.startups(id) on delete cascade,
  month       date not null check (month = date_trunc('month', month)::date),
  due_date    date not null,
  primary key (startup_id, month)
);

-- ---------------------------------------------------------------------------------------------
-- Comments on a document (the startup and Offradius staff can both write)
-- ---------------------------------------------------------------------------------------------
create table if not exists public.financial_comments (
  id           uuid primary key default gen_random_uuid(),
  startup_id   uuid not null references public.startups(id) on delete cascade,
  document_id  uuid not null references public.financial_documents(id) on delete cascade,
  body         text not null check (char_length(btrim(body)) between 1 and 2000),
  author_id    uuid references auth.users(id) on delete set null,
  author_name  text,
  author_role  text check (author_role in ('admin', 'employee', 'startup')),
  created_at   timestamptz not null default now()
);
create index if not exists financial_comments_doc_idx on public.financial_comments (document_id, created_at);

-- ---------------------------------------------------------------------------------------------
-- Row Level Security. Everyone who may open the startup can read. Documents and deadlines are
-- written only by the server (after its own checks), so they have no write policies.
-- ---------------------------------------------------------------------------------------------
alter table public.financial_documents enable row level security;
alter table public.financial_deadlines enable row level security;
alter table public.financial_comments enable row level security;

drop policy if exists "see financial documents" on public.financial_documents;
drop policy if exists "see financial deadlines" on public.financial_deadlines;
drop policy if exists "see financial comments" on public.financial_comments;
drop policy if exists "add financial comments" on public.financial_comments;
drop policy if exists "delete financial comments" on public.financial_comments;

create policy "see financial documents" on public.financial_documents for select to authenticated using (public.can_access_startup(startup_id));
create policy "see financial deadlines" on public.financial_deadlines for select to authenticated using (public.can_access_startup(startup_id));

create policy "see financial comments" on public.financial_comments for select to authenticated using (public.can_access_startup(startup_id));
create policy "add financial comments" on public.financial_comments for insert to authenticated
  with check (public.can_access_startup(startup_id) and author_id = auth.uid());
create policy "delete financial comments" on public.financial_comments for delete to authenticated
  using (public.can_access_startup(startup_id) and (author_id = auth.uid() or public.is_active_admin()));

-- ---------------------------------------------------------------------------------------------
-- Private bucket for the files (opened through short-lived signed links, up to 50 MB each)
-- ---------------------------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit)
values ('financial-files', 'financial-files', false, 52428800)
on conflict (id) do update set public = false, file_size_limit = 52428800;
