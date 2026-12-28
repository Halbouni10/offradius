-- The first month a startup is expected to report (months before it are never "overdue").
-- Run once in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.
-- (Requires 009_financial.sql to have been run first.)
--
-- Left empty, a startup's first month is simply the month it was added to the portal.

alter table public.startups
  add column if not exists first_report_month date
  check (first_report_month is null or first_report_month = date_trunc('month', first_report_month)::date);
