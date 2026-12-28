-- Financial figures: the numbers staff type in from a startup's monthly documents.
-- These feed the Analytics page. Run once in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.
-- (Requires 009 and 018 to have been run first.)

create table if not exists public.financial_figures (
  id               uuid primary key default gen_random_uuid(),
  startup_id       uuid not null references public.startups(id) on delete cascade,
  month            date not null check (month = date_trunc('month', month)::date),  -- always the 1st
  doc_type         text not null check (doc_type in ('income_statement', 'cash_flow', 'balance_sheet')),
  -- The typed numbers, e.g. {"revenue": 184000, "cost_of_sales": 91600, "operating_expenses": 40000}
  data             jsonb not null default '{}'::jsonb,
  entered_by_name  text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (startup_id, month, doc_type)
);
create index if not exists financial_figures_startup_idx on public.financial_figures (startup_id, month);

alter table public.financial_figures enable row level security;
drop policy if exists "see financial figures" on public.financial_figures;

-- Staff only: admins and the employees assigned to the startup. The startup itself can never read these.
-- Everything is written by the server only.
create policy "see financial figures" on public.financial_figures for select to authenticated using (public.can_manage_startup(startup_id));
