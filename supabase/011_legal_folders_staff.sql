-- Only Offradius staff (admins and employees) may create Legal folders; startups can only upload into them.
-- Run once in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.

drop policy if exists "add folders" on public.legal_folders;
create policy "add folders" on public.legal_folders for insert to authenticated
  with check (
    public.can_access_startup(startup_id)
    and created_by = auth.uid()
    and exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('admin', 'employee'))
  );
