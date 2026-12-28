-- Financial tab: extra, named document requests ("Tax certificate") and several files per slot.
-- Run once in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.
-- (Requires 009 to have been run first.)

-- An extra request that staff add to one startup's month.
create table if not exists public.financial_slots (
  id                      uuid primary key default gen_random_uuid(),
  startup_id              uuid not null references public.startups(id) on delete cascade,
  month                   date not null check (month = date_trunc('month', month)::date),
  name                    text not null check (char_length(btrim(name)) between 1 and 60),
  created_by              uuid references auth.users(id) on delete set null,
  created_by_name         text,
  created_at              timestamptz not null default now(),
  -- An employee asks for it to be removed; an admin then removes it or keeps it.
  removal_requested_by    uuid references auth.users(id) on delete set null,
  removal_requested_name  text,
  removal_requested_at    timestamptz
);
create index if not exists financial_slots_startup_idx on public.financial_slots (startup_id, month);

alter table public.financial_slots enable row level security;
drop policy if exists "see financial slots" on public.financial_slots;
create policy "see financial slots" on public.financial_slots for select to authenticated
  using (public.can_access_startup(startup_id));

-- Files: several per slot, and files can belong to an extra request.
alter table public.financial_documents add column if not exists slot_id uuid references public.financial_slots(id) on delete cascade;
alter table public.financial_documents drop constraint if exists financial_documents_startup_id_month_doc_type_key;
alter table public.financial_documents drop constraint if exists financial_documents_doc_type_check;
alter table public.financial_documents add constraint financial_documents_doc_type_check
  check (doc_type in ('financial_report', 'income_statement', 'cash_flow', 'balance_sheet', 'extra'));
alter table public.financial_documents drop constraint if exists financial_documents_extra_slot_check;
alter table public.financial_documents add constraint financial_documents_extra_slot_check
  check ((doc_type = 'extra') = (slot_id is not null));
create index if not exists financial_documents_slot_idx on public.financial_documents (slot_id);
create index if not exists financial_documents_slot_lookup_idx on public.financial_documents (startup_id, month, doc_type);
