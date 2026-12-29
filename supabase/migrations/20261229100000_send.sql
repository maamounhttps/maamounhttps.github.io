-- Phase 2: members propose documents. Everything they send waits for a reviewer.
begin;

-- ---------------------------------------------------------------------------
-- 1. Which files a member can add
-- ---------------------------------------------------------------------------
-- Limits per person, to protect the 1 GB of the free plan:
-- 20 files a day, and 5 files that no document uses yet.
create function private.can_add_file() returns boolean
language sql stable security definer set search_path = ''
as $$
  select
    private.has_role(array['admin'])
    or (
      exists (select 1 from public.memberships m where m.user_id = (select auth.uid()))
      and (
        select count(*) filter (where o.created_at > now() - interval '1 day') < 20
          and count(*) filter (where d.id is null) < 5
        from storage.objects o
        left join public.documents d on d.file_path = o.name
        where o.bucket_id = 'documents'
          and o.name like (select auth.uid())::text || '/%'
      )
    );
$$;
revoke execute on function private.can_add_file() from public, anon, authenticated;
grant execute on function private.can_add_file() to authenticated;

drop policy "documents: add" on storage.objects;
create policy "documents: add" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'documents'
    and name ~ (
      '^' || (select auth.uid())::text
      || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$'
    )
    and (select private.can_add_file())
  );

-- ---------------------------------------------------------------------------
-- 2. Checks shared by the functions below. The website cannot call them.
-- ---------------------------------------------------------------------------
-- The real size of a file that the caller just uploaded, or an error.
create function private.my_file_size(target_path text) returns integer
language plpgsql stable security definer set search_path = ''
as $$
declare
  real_size integer;
begin
  if split_part(target_path, '/', 1) is distinct from auth.uid()::text then
    raise exception 'This file is not in your folder' using errcode = '42501';
  end if;
  select (o.metadata ->> 'size')::integer into real_size
  from storage.objects o
  where o.bucket_id = 'documents' and o.name = target_path
    and o.metadata ->> 'mimetype' = 'application/pdf';
  if real_size is null then
    raise exception 'The file was not found in Storage' using errcode = 'P0002';
  end if;
  return real_size;
end;
$$;

-- A visible subject of one of my classes.
create function private.can_send_to(target_subject uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.subjects s
    where s.id = target_subject and not s.hidden and private.is_member(s.class_id)
  );
$$;

revoke execute on function private.my_file_size(text) from public, anon, authenticated;
revoke execute on function private.can_send_to(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Actions that the website can call
-- ---------------------------------------------------------------------------
-- Error codes: DF001 = too many pending documents, DF002 = this file is already published.
create function public.submit_document(
  subject_id uuid,
  type text,
  number smallint,
  title text,
  academic_year text,
  has_solution boolean,
  sharing_basis text,
  file_path text,
  file_hash text,
  page_count integer,
  replaces_id uuid
) returns uuid
language plpgsql volatile security definer set search_path = ''
as $$
declare
  me uuid := auth.uid();
  real_size integer;
  new_version integer := 1;
  new_id uuid;
begin
  if me is null or not private.can_send_to(submit_document.subject_id) then
    raise exception 'You cannot send to this subject' using errcode = '42501';
  end if;

  -- One at a time per person, so that simultaneous requests cannot pass the limit.
  perform pg_advisory_xact_lock(hashtextextended(me::text, 1));
  if (
    select count(*) from public.documents d where d.uploaded_by = me and d.status = 'pending'
  ) >= 10 then
    raise exception 'Too many pending documents' using errcode = 'DF001';
  end if;

  real_size := private.my_file_size(submit_document.file_path);

  if exists (
    select 1 from public.documents d
    where d.file_hash = submit_document.file_hash and d.status = 'approved'
  ) then
    raise exception 'This file is already published' using errcode = 'DF002';
  end if;

  if submit_document.replaces_id is not null then
    -- Only a published document of the same subject can be replaced.
    select d.version + 1 into new_version
    from public.documents d
    where d.id = submit_document.replaces_id
      and d.subject_id = submit_document.subject_id
      and private.can_read_published(d.id);
    if new_version is null then
      raise exception 'The document to replace was not found' using errcode = '42501';
    end if;
  end if;

  -- The status and the sender are written here. The website cannot choose them.
  insert into public.documents (
    subject_id, type, number, title, academic_year, has_solution, sharing_basis, status,
    version, replaces_id, file_path, file_hash, file_size, page_count, uploaded_by
  ) values (
    submit_document.subject_id, submit_document.type, submit_document.number,
    btrim(submit_document.title), submit_document.academic_year, submit_document.has_solution,
    submit_document.sharing_basis, 'pending', new_version, submit_document.replaces_id,
    submit_document.file_path, submit_document.file_hash, real_size,
    submit_document.page_count, me
  ) returning id into new_id;
  return new_id;
end;
$$;

-- After "changes requested": the student corrects the details and sends a new file.
create function public.resubmit_document(
  document_id uuid,
  subject_id uuid,
  type text,
  number smallint,
  title text,
  academic_year text,
  has_solution boolean,
  sharing_basis text,
  file_path text,
  file_hash text,
  page_count integer
) returns uuid
language plpgsql volatile security definer set search_path = ''
as $$
declare
  me uuid := auth.uid();
  real_size integer;
  current_status text;
begin
  -- "for update": nobody else can change this document until we finish.
  select d.status into current_status
  from public.documents d
  where d.id = resubmit_document.document_id and d.uploaded_by = me
  for update;
  if current_status is distinct from 'needs_changes'
     or not private.can_send_to(resubmit_document.subject_id) then
    raise exception 'This document cannot be sent again' using errcode = '42501';
  end if;

  real_size := private.my_file_size(resubmit_document.file_path);

  if exists (
    select 1 from public.documents d
    where d.file_hash = resubmit_document.file_hash and d.status = 'approved'
  ) then
    raise exception 'This file is already published' using errcode = 'DF002';
  end if;

  update public.documents d set
    -- A new version stays in the subject of the document it replaces.
    subject_id = case when d.replaces_id is null
      then resubmit_document.subject_id else d.subject_id end,
    type = resubmit_document.type,
    number = resubmit_document.number,
    title = btrim(resubmit_document.title),
    academic_year = resubmit_document.academic_year,
    has_solution = resubmit_document.has_solution,
    sharing_basis = resubmit_document.sharing_basis,
    file_path = resubmit_document.file_path,
    file_hash = resubmit_document.file_hash,
    file_size = real_size,
    page_count = resubmit_document.page_count,
    status = 'pending',
    submitted_at = now(),
    reviewed_by = null,
    reviewed_at = null,
    review_reason = null
  where d.id = resubmit_document.document_id;
  return resubmit_document.document_id;
end;
$$;

-- Cancels my own document while it waits. Its file can then be deleted.
create function public.withdraw_document(document_id uuid) returns void
language plpgsql volatile security definer set search_path = ''
as $$
begin
  delete from public.documents d
  where d.id = withdraw_document.document_id
    and d.uploaded_by = auth.uid()
    and d.status in ('pending', 'needs_changes');
  if not found then
    raise exception 'This document cannot be withdrawn' using errcode = '42501';
  end if;
end;
$$;

-- Everything I sent, with the reviewer's reason. A function, because members
-- must not read the column review_reason of other people's documents.
create function public.my_documents() returns table (
  id uuid,
  subject_id uuid,
  subject_name text,
  type text,
  number smallint,
  title text,
  academic_year text,
  has_solution boolean,
  sharing_basis text,
  status text,
  version integer,
  file_path text,
  review_reason text,
  submitted_at timestamptz
)
language sql stable security definer set search_path = ''
as $$
  select d.id, d.subject_id, s.name, d.type, d.number, d.title, d.academic_year,
    d.has_solution, d.sharing_basis, d.status, d.version, d.file_path, d.review_reason,
    d.submitted_at
  from public.documents d
  join public.subjects s on s.id = d.subject_id
  where d.uploaded_by = (select auth.uid())
  order by d.submitted_at desc;
$$;

revoke execute on function public.submit_document(
  uuid, text, smallint, text, text, boolean, text, text, text, integer, uuid
) from public, anon, authenticated;
revoke execute on function public.resubmit_document(
  uuid, uuid, text, smallint, text, text, boolean, text, text, text, integer
) from public, anon, authenticated;
revoke execute on function public.withdraw_document(uuid) from public, anon, authenticated;
revoke execute on function public.my_documents() from public, anon, authenticated;

grant execute on function public.submit_document(
  uuid, text, smallint, text, text, boolean, text, text, text, integer, uuid
) to authenticated;
grant execute on function public.resubmit_document(
  uuid, uuid, text, smallint, text, text, boolean, text, text, text, integer
) to authenticated;
grant execute on function public.withdraw_document(uuid) to authenticated;
grant execute on function public.my_documents() to authenticated;

commit;
