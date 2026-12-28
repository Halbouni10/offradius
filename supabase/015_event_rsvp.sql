-- Calendar: the startup confirms, declines or asks for another date for each event.
-- Run once in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.
-- (Requires 006_calendar.sql to have been run first.)
--
-- Startups don't write to the table directly: their answer is saved by the server after it checks
-- they may open that startup. Staff changing an event's details sets the answer back to "pending".

alter table public.calendar_events
  add column if not exists rsvp text not null default 'pending'
    check (rsvp in ('pending', 'confirmed', 'declined', 'change_requested')),
  add column if not exists rsvp_note text check (rsvp_note is null or char_length(rsvp_note) <= 1000),
  add column if not exists rsvp_proposed_at timestamptz,
  add column if not exists rsvp_by uuid references auth.users(id) on delete set null,
  add column if not exists rsvp_at timestamptz;
