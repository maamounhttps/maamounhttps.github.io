-- Phase 1, file 2 of 3: the private place for PDF files.
begin;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('documents', 'documents', false, 10485760, array['application/pdf']);

-- True when a document uses this file. Such a file can never be deleted by its sender.
create function private.file_is_used(target_path text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.documents d where d.file_path = target_path);
$$;

create function private.file_is_published(target_path text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.documents d
    where d.file_path = target_path and private.can_read_published(d.id)
  );
$$;

revoke execute on function private.file_is_used(text) from public, anon, authenticated;
revoke execute on function private.file_is_published(text) from public, anon, authenticated;
grant execute on function private.file_is_used(text) to authenticated;
grant execute on function private.file_is_published(text) to authenticated;

create policy "documents: read" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'documents'
    and (
      (storage.foldername(name))[1] = (select auth.uid())::text
      or (select private.has_role(array['moderator', 'admin']))
      or private.file_is_published(name)
    )
  );

-- Path: {my id}/{random uuid}.pdf. Phase 1: the admin only. Phase 2 will open it to members.
create policy "documents: add" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'documents'
    and (select private.has_role(array['admin']))
    and name ~ (
      '^' || (select auth.uid())::text
      || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$'
    )
  );

-- Only to clean up a file that was uploaded but never linked to a document.
create policy "documents: delete unused" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'documents'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and not private.file_is_used(name)
  );

-- There is no "update" policy on purpose: a file can never be overwritten.

commit;
