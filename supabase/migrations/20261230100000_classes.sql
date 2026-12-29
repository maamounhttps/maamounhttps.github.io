-- Phase 7: several classes. Anyone can propose a class, members can propose a subject,
-- and only the admin approves. Each class stays separate from the others.
begin;

-- ---------------------------------------------------------------------------
-- 1. Proposals
-- ---------------------------------------------------------------------------
create table public.proposals (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('class', 'subject')),
  -- A subject: the class that receives it. A class: filled in when it is approved.
  class_id uuid references public.classes (id) on delete cascade,
  class_name text check (char_length(class_name) between 2 and 40),
  level text check (char_length(level) between 1 and 20),
  -- [{"name": "ASD", "semester": 1}]. Exactly one for a proposed subject.
  subjects jsonb not null check (jsonb_typeof(subjects) = 'array'),
  message text check (char_length(message) <= 300),
  -- An account, not a profile: this person may not be a member of any class yet.
  proposed_by uuid not null references auth.users (id) on delete cascade,
  display_name text not null check (char_length(display_name) between 2 and 40),
  status text not null default 'waiting'
    check (status in ('waiting', 'approved', 'refused', 'withdrawn')),
  reason text check (char_length(reason) <= 1000),
  decided_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  check (kind = 'subject' or (class_name is not null and level is not null)),
  check (kind = 'class' or class_id is not null)
);
create index proposals_person_idx on public.proposals (proposed_by, created_at);

-- No policy and no grant: the website uses only the functions below.
alter table public.proposals enable row level security;
revoke all on public.proposals from anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Two classes can have the same subject and the same file
-- ---------------------------------------------------------------------------
-- The address of a subject (#/s/asd) is unique on the whole site, so old links still work.
-- The next "ASD", in another class, receives "asd-2".
create unique index subjects_slug_idx on public.subjects (slug);

-- The same file cannot be published twice in one class. The functions check the class,
-- one at a time. This index is a second protection, for one subject.
drop index public.documents_approved_hash_idx;
create unique index documents_approved_hash_idx on public.documents (subject_id, file_hash)
  where status = 'approved';

-- ---------------------------------------------------------------------------
-- 3. Helpers
-- ---------------------------------------------------------------------------
-- The admin decides everywhere. A moderator decides only in their own class.
create function private.can_review(target_document uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select private.has_role(array['admin']) or (
    private.has_role(array['moderator']) and exists (
      select 1 from public.documents d join public.subjects s on s.id = d.subject_id
      where d.id = target_document and private.is_member(s.class_id)
    )
  );
$$;

create function private.can_review_file(target_path text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.documents d
    where d.file_path = target_path and private.can_review(d.id)
  );
$$;

create function private.is_online_in_class(target_hash text, target_subject uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.documents d
    join public.subjects s on s.id = d.subject_id
    join public.subjects mine on mine.class_id = s.class_id and mine.id = target_subject
    where d.file_hash = target_hash and d.status = 'approved'
  );
$$;

-- "ASD", or "ASD (GLSI2)" for the admin, who is in several classes.
create function private.subject_label(target_subject uuid) returns text
language sql stable security definer set search_path = ''
as $$
  select s.name || case when (
    select count(*) from public.memberships m where m.user_id = (select auth.uid())
  ) > 1 then ' (' || c.name || ')' else '' end
  from public.subjects s join public.classes c on c.id = s.class_id
  where s.id = target_subject;
$$;

-- Spaces are cleaned, and an empty text becomes null.
create function private.clean_line(value text) returns text
language sql immutable set search_path = ''
as $$
  select nullif(btrim(regexp_replace(coalesce(value, ''), '\s+', ' ', 'g')), '');
$$;

-- The proposed subjects, with only a name and a semester, or an error.
create function private.clean_subjects(subjects jsonb, at_least integer, at_most integer)
returns jsonb
language plpgsql immutable set search_path = ''
as $$
declare
  item jsonb;
  clean jsonb := '[]';
  clean_name text;
begin
  if subjects is null or jsonb_typeof(subjects) <> 'array'
     or jsonb_array_length(subjects) not between at_least and at_most then
    raise exception 'Bad list of subjects' using errcode = '23514';
  end if;
  for item in select value from jsonb_array_elements(subjects) loop
    clean_name := private.clean_line(item ->> 'name');
    if clean_name is null or char_length(clean_name) > 80
       or coalesce(item ->> 'semester', '') !~ '^[1-6]$' then
      raise exception 'Bad subject' using errcode = '23514';
    end if;
    clean := clean || jsonb_build_object(
      'name', clean_name, 'semester', (item ->> 'semester')::integer
    );
  end loop;
  return clean;
end;
$$;

create function private.class_exists(class_name text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.classes c
    where lower(c.name) = lower(private.clean_line(class_exists.class_name))
  );
$$;

-- Adds a subject at the end of its class. Its address gets a number if it is taken.
create function private.add_subject(
  class_id uuid, name text, slug text, file_code text, semester smallint, hidden boolean
) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  clean_name text := private.clean_line(add_subject.name);
  free_slug text := add_subject.slug;
  number integer := 1;
begin
  perform pg_advisory_xact_lock(hashtextextended('daftari subjects', 0));
  if exists (
    select 1 from public.subjects s
    where s.class_id = add_subject.class_id
      and (s.slug = add_subject.slug or lower(s.name) = lower(clean_name))
  ) then
    raise exception 'This subject already exists' using errcode = '23505';
  end if;
  while exists (select 1 from public.subjects s where s.slug = free_slug) loop
    number := number + 1;
    free_slug := add_subject.slug || '-' || number;
  end loop;
  insert into public.subjects (class_id, name, slug, file_code, semester, hidden, sort_order)
  values (
    add_subject.class_id, clean_name, free_slug, add_subject.file_code, add_subject.semester,
    add_subject.hidden,
    (select coalesce(max(s.sort_order), 0) + 1 from public.subjects s
     where s.class_id = add_subject.class_id)
  );
end;
$$;

-- A class code must be long, and different from the code of every other class.
create function private.replace_class_code(target_class uuid, code text, expires_on date)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  clean_code text := upper(btrim(coalesce(replace_class_code.code, '')));
begin
  if clean_code !~ '^[A-Z0-9-]{10,64}$'
     or replace_class_code.expires_on is null or replace_class_code.expires_on <= current_date
     or exists (
       select 1 from public.class_codes c
       where c.active and c.class_id <> target_class
         and c.code_hash = extensions.crypt(clean_code, c.code_hash)
     ) then
    raise exception 'Bad code or date' using errcode = '23514';
  end if;
  perform private.set_class_code(
    (select c.name from public.classes c where c.id = target_class),
    clean_code, replace_class_code.expires_on
  );
end;
$$;

-- Everything in "private" is closed, except what the access rules below use.
revoke execute on function private.can_review(uuid) from public, anon, authenticated;
revoke execute on function private.can_review_file(text) from public, anon, authenticated;
revoke execute on function private.is_online_in_class(text, uuid) from public, anon, authenticated;
revoke execute on function private.subject_label(uuid) from public, anon, authenticated;
revoke execute on function private.clean_line(text) from public, anon, authenticated;
revoke execute on function private.clean_subjects(jsonb, integer, integer)
  from public, anon, authenticated;
revoke execute on function private.class_exists(text) from public, anon, authenticated;
revoke execute on function private.add_subject(uuid, text, text, text, smallint, boolean)
  from public, anon, authenticated;
revoke execute on function private.replace_class_code(uuid, text, date)
  from public, anon, authenticated;
grant execute on function private.can_review(uuid) to authenticated;
grant execute on function private.can_review_file(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Moderators read only the documents and the files of their class
-- ---------------------------------------------------------------------------
drop policy "Reviewers read every document" on public.documents;
create policy "Reviewers read the documents of their class" on public.documents
  for select to authenticated
  using ((select private.has_role(array['moderator', 'admin'])) and private.can_review(id));

drop policy "documents: read" on storage.objects;
create policy "documents: read" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'documents'
    and (
      (storage.foldername(name))[1] = (select auth.uid())::text
      or (select private.has_role(array['admin']))
      or ((select private.has_role(array['moderator'])) and private.can_review_file(name))
      or private.file_is_published(name)
    )
  );

-- ---------------------------------------------------------------------------
-- 5. The same functions as before, limited to one class
-- ---------------------------------------------------------------------------
create or replace function public.submit_document(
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

  if private.is_online_in_class(submit_document.file_hash, submit_document.subject_id) then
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

create or replace function public.resubmit_document(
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

  if private.is_online_in_class(resubmit_document.file_hash, resubmit_document.subject_id) then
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

create or replace function public.my_documents() returns table (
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
  select d.id, d.subject_id, private.subject_label(s.id), d.type, d.number, d.title, d.academic_year,
    d.has_solution, d.sharing_basis, d.status, d.version, d.file_path, d.review_reason,
    d.submitted_at
  from public.documents d
  join public.subjects s on s.id = d.subject_id
  where d.uploaded_by = (select auth.uid())
  order by d.submitted_at desc;
$$;

create or replace function public.review_document(
  document_id uuid,
  seen_file_path text,
  decision text,
  reason text
) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  me uuid := auth.uid();
  doc public.documents;
  old_id uuid;
  new_version integer;
  final_reason text;
begin
  perform private.require_reviewer();
  if decision is null or decision not in ('approve', 'request_changes', 'reject') then
    raise exception 'Unknown decision' using errcode = '23514';
  end if;

  -- One decision at a time on the whole site, so that two reviewers
  -- cannot publish two versions of the same document together.
  perform pg_advisory_xact_lock(hashtextextended('daftari review', 0));

  select * into doc from public.documents d where d.id = review_document.document_id for update;
  if doc.id is null or doc.status <> 'pending'
     or doc.file_path is distinct from review_document.seen_file_path then
    raise exception 'This document changed' using errcode = 'DF003';
  end if;
  if not private.can_review(doc.id) or not private.can_decide(doc.uploaded_by) then
    raise exception 'You cannot review your own document' using errcode = '42501';
  end if;

  if decision <> 'approve' then
    final_reason := private.clean_reason(review_document.reason);
    update public.documents d set
      status = case decision when 'reject' then 'rejected' else 'needs_changes' end,
      review_reason = final_reason, reviewed_by = me, reviewed_at = now()
    where d.id = doc.id;
  else
    new_version := doc.version;
    if doc.replaces_id is not null then
      select greatest(doc.version, max(d.version) + 1) into new_version
      from public.documents d
      where d.id in (select private.all_versions(doc.id))
        and d.status in ('approved', 'hidden', 'archived');

      -- Hidden versions too: otherwise a report could bring an old one back online.
      for old_id in
        update public.documents d set status = 'archived'
        where d.id in (select private.all_versions(doc.id))
          and d.id <> doc.id and d.status in ('approved', 'hidden')
          -- A version that a reviewer removed stays removed.
          and (d.status = 'approved' or exists (
            select 1 from public.reports r where r.document_id = d.id and r.status = 'open'
          ))
        returning d.id
      loop
        insert into public.review_log (document_id, actor_id, action)
        values (old_id, me, 'archive');
      end loop;
    end if;

    if private.is_online_in_class(doc.file_hash, doc.subject_id) then
      raise exception 'This file is already published' using errcode = 'DF002';
    end if;
    update public.documents d set
      status = 'approved', version = new_version,
      review_reason = null, reviewed_by = me, reviewed_at = now()
    where d.id = doc.id;
  end if;

  insert into public.review_log (document_id, actor_id, action, reason)
  values (doc.id, me, decision, final_reason);
end;
$$;

create or replace function public.handle_report(report_id uuid, decision text, reason text) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  me uuid := auth.uid();
  report public.reports;
  doc public.documents;
  final_reason text;
begin
  perform private.require_reviewer();
  if decision is null or decision not in ('keep', 'remove') then
    raise exception 'Unknown decision' using errcode = '23514';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('daftari review', 0));

  select * into report from public.reports r where r.id = handle_report.report_id;
  if report.id is null or report.status <> 'open' then
    raise exception 'This report was already handled' using errcode = 'DF003';
  end if;
  select * into doc from public.documents d where d.id = report.document_id for update;
  if not private.can_review(doc.id) or not private.can_decide(doc.uploaded_by) then
    raise exception 'You cannot decide about your own document' using errcode = '42501';
  end if;

  if decision = 'remove' then
    final_reason := private.clean_reason(handle_report.reason);
    update public.documents d set
      status = 'hidden', review_reason = final_reason, reviewed_by = me, reviewed_at = now()
    where d.id = doc.id;
    -- The document is gone, so its other reports are answered too.
    update public.reports r set status = 'removed', handled_by = me, handled_at = now()
    where r.document_id = doc.id and r.status = 'open';
    insert into public.review_log (document_id, actor_id, action, reason)
    values (doc.id, me, 'hide', final_reason);
    return;
  end if;

  update public.reports r set status = 'kept', handled_by = me, handled_at = now()
  where r.id = report.id;
  -- Back online, unless another serious report still waits.
  if doc.status = 'hidden' and not exists (
    select 1 from public.reports r
    where r.document_id = doc.id and r.status = 'open'
      and r.reason in ('no_permission', 'personal_info')
  ) then
    if private.is_online_in_class(doc.file_hash, doc.subject_id) then
      raise exception 'This file is already published' using errcode = 'DF002';
    end if;
    update public.documents d set status = 'approved' where d.id = doc.id;
    insert into public.review_log (document_id, actor_id, action) values (doc.id, me, 'restore');
  else
    insert into public.review_log (document_id, actor_id, action) values (doc.id, me, 'keep');
  end if;
end;
$$;

create or replace function public.review_queue() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.require_reviewer();
  return jsonb_build_object(
    'documents', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', d.id, 'title', d.title, 'type', d.type, 'number', d.number,
        'academic_year', d.academic_year, 'subject_name', private.subject_label(s.id),
        'sender', p.display_name, 'submitted_at', d.submitted_at,
        'is_new_version', d.replaces_id is not null
      ) order by d.submitted_at), '[]')
      from public.documents d
      join public.subjects s on s.id = d.subject_id
      left join public.profiles p on p.id = d.uploaded_by
      where d.status = 'pending' and private.can_review(d.id)
    ),
    'reports', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', r.id, 'document_id', d.id, 'title', d.title, 'subject_name', private.subject_label(s.id),
        'document_status', d.status, 'reason', r.reason, 'details', r.details,
        'reporter', p.display_name, 'created_at', r.created_at,
        'can_decide', private.can_decide(d.uploaded_by)
      ) order by r.created_at), '[]')
      from public.reports r
      join public.documents d on d.id = r.document_id
      join public.subjects s on s.id = d.subject_id
      left join public.profiles p on p.id = r.reported_by
      where r.status = 'open' and private.can_review(d.id)
    )
  );
end;
$$;

create or replace function public.review_details(document_id uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  doc public.documents;
begin
  perform private.require_reviewer();
  select * into doc from public.documents d where d.id = review_details.document_id;
  if not private.can_review(doc.id) then
    raise exception 'This document is not in your class' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'sender', (select p.display_name from public.profiles p where p.id = doc.uploaded_by),
    'can_decide', private.can_decide(doc.uploaded_by),
    'duplicates', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', d.id, 'title', d.title, 'status', d.status, 'version', d.version,
        'same_file', d.file_hash = doc.file_hash,
        'is_replaced', d.id is not distinct from doc.replaces_id
      ) order by d.file_hash = doc.file_hash desc, d.submitted_at desc), '[]')
      from public.documents d
      where d.id <> doc.id
        and d.subject_id in (
          select s.id from public.subjects s
          join public.subjects mine on mine.class_id = s.class_id and mine.id = doc.subject_id
        ) and (
        d.id = doc.replaces_id
        or d.file_hash = doc.file_hash
        or (
          d.subject_id = doc.subject_id and d.type = doc.type
          and d.number is not distinct from doc.number
          and d.academic_year = doc.academic_year
          and d.status in ('pending', 'approved', 'hidden')
        )
      )
    ),
    'rejections', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', d.id, 'title', d.title, 'reason', d.review_reason, 'date', d.reviewed_at
      ) order by d.reviewed_at desc), '[]')
      from public.documents d
      where d.uploaded_by = doc.uploaded_by and d.id <> doc.id and d.status = 'rejected'
        and private.can_review(d.id)
    ),
    'history', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', l.id, 'action', l.action, 'reason', l.reason, 'date', l.created_at,
        'actor', p.display_name, 'automatic', l.action = 'hide' and l.actor_id is null
      ) order by l.id desc), '[]')
      from public.review_log l
      left join public.profiles p on p.id = l.actor_id
      where l.document_id = doc.id
    )
  );
end;
$$;

create or replace function public.admin_restore_document(document_id uuid) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  doc public.documents;
begin
  perform private.require_admin();
  perform pg_advisory_xact_lock(hashtextextended('daftari review', 0));
  select * into doc from public.documents d
  where d.id = admin_restore_document.document_id for update;
  if doc.id is null or not private.is_finished(doc.id) then
    raise exception 'This document changed' using errcode = 'DF003';
  end if;
  if not exists (
    select 1 from storage.objects o where o.bucket_id = 'documents' and o.name = doc.file_path
  ) then
    raise exception 'The file was deleted' using errcode = 'P0002';
  end if;

  if doc.status = 'rejected' then
    update public.documents d set
      status = 'pending', review_reason = null, reviewed_by = null, reviewed_at = null
    where d.id = doc.id;
    insert into public.review_log (document_id, actor_id, action)
    values (doc.id, auth.uid(), 'reopen');
    return;
  end if;

  -- "hidden" too: a report may bring that version back online.
  if exists (
    select 1 from public.documents d
    where d.id in (select private.all_versions(doc.id)) and d.id <> doc.id
      and (d.status = 'approved' or (d.status = 'hidden' and not private.is_finished(d.id)))
  ) then
    raise exception 'Another version is online' using errcode = 'DF006';
  end if;
  if private.is_online_in_class(doc.file_hash, doc.subject_id) then
    raise exception 'This file is already published' using errcode = 'DF002';
  end if;
  update public.documents d set
    status = 'approved', review_reason = null, reviewed_by = auth.uid(), reviewed_at = now()
  where d.id = doc.id;
  insert into public.review_log (document_id, actor_id, action)
  values (doc.id, auth.uid(), 'restore');
end;
$$;

create or replace function public.list_requests() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  me uuid := auth.uid();
  is_reviewer boolean := private.has_role(array['moderator', 'admin']);
begin
  if me is null or not exists (select 1 from public.memberships m where m.user_id = me) then
    raise exception 'Only members can do this' using errcode = '42501';
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', x.id, 'subject_name', x.subject_name, 'subject_slug', x.slug, 'type', x.type,
      'number', x.number, 'academic_year', x.academic_year, 'note', x.note,
      'state', x.state, 'people', x.people, 'wanted_by_me', x.wanted_by_me,
      'asked_by', case when is_reviewer then x.asked_by end,
      'close_reason', x.close_reason,
      'answer', (
        select jsonb_build_object('id', d.id, 'title', d.title)
        from public.documents d where d.id = x.answer_id
      ),
      -- Without a number, a person must say which document is the right one.
      'candidates', case
        when x.state = 'open' and x.number is null and (is_reviewer or x.requested_by = me) then (
          select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'title', c.title)), '[]')
          from (
            select d.id, d.title from public.documents d
            where d.status = 'approved' and d.subject_id = x.subject_id and d.type = x.type
              and d.academic_year = x.academic_year
            order by d.reviewed_at desc limit 20
          ) c
        ) else '[]' end
    ) order by x.people desc, x.created_at), '[]')
    from (
      select r.*, private.subject_label(s.id) as subject_name, s.slug, p.display_name as asked_by, a.answer_id,
        case
          when r.closed_at is not null then 'closed'
          when a.answer_id is not null then 'found'
          else 'open'
        end as state,
        (select count(*) from public.request_votes v where v.request_id = r.id) as people,
        exists (
          select 1 from public.request_votes v where v.request_id = r.id and v.user_id = me
        ) as wanted_by_me
      from public.requests r
      join public.subjects s on s.id = r.subject_id
      left join public.profiles p on p.id = r.requested_by
      cross join lateral (select private.request_answer(r.id) as answer_id) a
      where private.can_send_to(r.subject_id)
    ) x
    where case x.state
      when 'open' then private.request_is_open(x.id)
      -- The reason of a closed request is only for the person who asked.
      when 'closed' then x.requested_by = me and x.closed_at > now() - interval '30 days'
      -- Found less than 30 days ago. A new version does not start the 30 days again.
      else coalesce(
        case when x.number is null then x.found_at end,
        (
          select min(d.reviewed_at) from public.documents d
          where d.subject_id = x.subject_id and d.type = x.type and d.number = x.number
            and d.academic_year = x.academic_year and d.status in ('approved', 'archived')
        ),
        now()
      ) > now() - interval '30 days'
    end
  );
end;
$$;

create or replace function public.close_request(request_id uuid, reason text) returns void
language plpgsql volatile security definer set search_path = ''
as $$
begin
  perform private.require_reviewer();
  perform pg_advisory_xact_lock(hashtextextended('daftari requests', 0));
  update public.requests r set
    closed_at = now(), closed_by = auth.uid(),
    close_reason = private.clean_reason(close_request.reason)
  where r.id = close_request.request_id and private.can_send_to(r.subject_id)
    and private.request_is_open(r.id);
  if not found then
    raise exception 'This request changed' using errcode = 'DF003';
  end if;
end;
$$;

create or replace function public.admin_publish_document(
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
  new_id uuid;
begin
  if me is null or not private.has_role(array['admin']) then
    raise exception 'Only the admin can do this' using errcode = '42501';
  end if;

  if split_part(admin_publish_document.file_path, '/', 1) <> me::text then
    raise exception 'This file is not in your folder' using errcode = '42501';
  end if;

  -- The size comes from Storage, not from the browser.
  select (o.metadata ->> 'size')::integer into real_size
  from storage.objects o
  where o.bucket_id = 'documents'
    and o.name = admin_publish_document.file_path
    and o.metadata ->> 'mimetype' = 'application/pdf';
  if real_size is null then
    raise exception 'The file was not found in Storage' using errcode = 'P0002';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('daftari review', 0));
  if private.is_online_in_class(
    admin_publish_document.file_hash, admin_publish_document.subject_id
  ) then
    raise exception 'This file is already published' using errcode = 'DF002';
  end if;

  insert into public.documents (
    subject_id, type, number, title, academic_year, has_solution, sharing_basis, status,
    file_path, file_hash, file_size, page_count, uploaded_by, reviewed_by, reviewed_at
  ) values (
    admin_publish_document.subject_id, admin_publish_document.type,
    admin_publish_document.number, btrim(admin_publish_document.title),
    admin_publish_document.academic_year, admin_publish_document.has_solution,
    admin_publish_document.sharing_basis, 'approved',
    admin_publish_document.file_path, admin_publish_document.file_hash, real_size,
    admin_publish_document.page_count, me, me, now()
  ) returning id into new_id;

  insert into public.review_log (document_id, actor_id, action) values (new_id, me, 'approve');
  return new_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. The admin chooses the class to manage. Without class_id: the admin's first class.
-- ---------------------------------------------------------------------------
drop function public.admin_overview();
drop function public.admin_save_subject(uuid, text, text, text, smallint, boolean);
drop function public.admin_set_class_code(text, date);

create function public.admin_overview(class_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  target uuid := coalesce(admin_overview.class_id, private.my_class());
begin
  perform private.require_admin();
  return jsonb_build_object(
    'class_id', target,
    'classes', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', c.id, 'name', c.name, 'level', c.level
      ) order by c.created_at, c.name), '[]')
      from public.classes c
    ),
    'subjects', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', s.id, 'semester', s.semester, 'name', s.name, 'file_code', s.file_code,
        'hidden', s.hidden,
        'documents', (select count(*) from public.documents d where d.subject_id = s.id)
      ) order by s.semester, s.sort_order, s.name), '[]')
      from public.subjects s where s.class_id = target
    ),
    'code_expires_at', (
      select c.expires_at from public.class_codes c
      where c.class_id = target and c.active
    ),
    'members', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', p.id, 'display_name', p.display_name, 'role', p.role, 'joined_at', m.joined_at
      ) order by p.role, p.display_name), '[]')
      from public.memberships m join public.profiles p on p.id = m.user_id
      where m.class_id = target
    ),
    -- Real sizes, from Storage. "unused": files that no document uses.
    'storage', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'status', x.status, 'files', x.files, 'bytes', x.bytes
      ) order by x.bytes desc), '[]')
      from (
        select coalesce(d.status, 'unused') as status, count(*) as files,
          coalesce(sum((o.metadata ->> 'size')::bigint), 0) as bytes
        from storage.objects o left join public.documents d on d.file_path = o.name
        where o.bucket_id = 'documents' group by 1
      ) x
    ),
    'finished', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', d.id, 'title', d.title, 'subject_name', private.subject_label(s.id), 'status', d.status,
        'version', d.version, 'reason', d.review_reason, 'file_path', d.file_path,
        'bytes', (o.metadata ->> 'size')::bigint
      ) order by (o.metadata ->> 'size')::bigint desc), '[]')
      from public.documents d
      join public.subjects s on s.id = d.subject_id
      -- Without its file, a document cannot be restored and frees nothing.
      join storage.objects o on o.bucket_id = 'documents' and o.name = d.file_path
      where private.is_finished(d.id)
    )
  );
end;
$$;

-- Without subject_id: adds a subject. With it: changes the subject, but never its address.
create function public.admin_save_subject(
  subject_id uuid, name text, slug text, file_code text, semester smallint, hidden boolean,
  class_id uuid default null
) returns void
language plpgsql volatile security definer set search_path = ''
as $$
begin
  perform private.require_admin();
  if admin_save_subject.subject_id is null then
    perform private.add_subject(
      coalesce(admin_save_subject.class_id, private.my_class()), admin_save_subject.name,
      admin_save_subject.slug, admin_save_subject.file_code, admin_save_subject.semester,
      admin_save_subject.hidden
    );
    return;
  end if;
  update public.subjects s set
    name = btrim(admin_save_subject.name), file_code = admin_save_subject.file_code,
    semester = admin_save_subject.semester, hidden = admin_save_subject.hidden
  where s.id = admin_save_subject.subject_id;
  if not found then
    raise exception 'Unknown subject' using errcode = '42501';
  end if;
end;
$$;

create or replace function public.admin_order_subjects(subject_ids uuid[]) returns void
language plpgsql volatile security definer set search_path = ''
as $$
begin
  perform private.require_admin();
  update public.subjects s set sort_order = wanted.position
  from unnest(admin_order_subjects.subject_ids) with ordinality as wanted (id, position)
  where s.id = wanted.id;
end;
$$;

create or replace function public.admin_delete_subject(subject_id uuid) returns void
language plpgsql volatile security definer set search_path = ''
as $$
begin
  perform private.require_admin();
  delete from public.subjects s
  where s.id = admin_delete_subject.subject_id;
end;
$$;

create function public.admin_set_class_code(code text, expires_on date, class_id uuid default null)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
begin
  perform private.require_admin();
  perform private.replace_class_code(
    coalesce(admin_set_class_code.class_id, private.my_class()),
    admin_set_class_code.code, admin_set_class_code.expires_on
  );
end;
$$;

create or replace function public.admin_set_moderator(member_id uuid, is_moderator boolean) returns void
language plpgsql volatile security definer set search_path = ''
as $$
begin
  perform private.require_admin();
  update public.profiles p set
    role = case when admin_set_moderator.is_moderator then 'moderator' else 'student' end
  where p.id = admin_set_moderator.member_id and p.role <> 'admin'
    and exists (
      select 1 from public.memberships m
      where m.user_id = p.id
    );
  if not found then
    raise exception 'This role cannot be changed' using errcode = '42501';
  end if;
end;
$$;

-- For somebody who changes class, or who must leave. Their documents stay.
-- They can join a class again with its code, as a student.
create function public.admin_remove_member(member_id uuid, class_id uuid) returns void
language plpgsql volatile security definer set search_path = ''
as $$
begin
  perform private.require_admin();
  delete from public.memberships m
  using public.profiles p
  where p.id = m.user_id and p.role <> 'admin'
    and m.user_id = admin_remove_member.member_id and m.class_id = admin_remove_member.class_id;
  if not found then
    raise exception 'This member cannot be removed' using errcode = '42501';
  end if;
  update public.profiles p set role = 'student' where p.id = admin_remove_member.member_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. Proposing
-- ---------------------------------------------------------------------------
-- Error codes: DF009 = it already exists, DF010 = too many proposals.
create function public.propose_class(
  class_name text, level text, display_name text, subjects jsonb, message text
) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  me uuid := auth.uid();
  clean_class text := private.clean_line(propose_class.class_name);
  -- A member keeps the name that the class already knows.
  clean_name text := coalesce(
    (select p.display_name from public.profiles p
     join public.memberships m on m.user_id = p.id where p.id = me limit 1),
    private.clean_line(propose_class.display_name)
  );
begin
  if me is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  -- No "@", so that nobody publishes an email address by mistake.
  if clean_name is null or char_length(clean_name) not between 2 and 40 or clean_name like '%@%'
     or clean_class is null or char_length(clean_class) not between 2 and 40
     or private.clean_line(propose_class.level) is null then
    raise exception 'Bad name' using errcode = '23514';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(me::text, 2));
  if (
    select count(*) filter (where p.status = 'waiting') >= 1 or count(*) >= 3
    from public.proposals p
    where p.proposed_by = me and p.kind = 'class'
      and (p.status = 'waiting' or p.created_at > now() - interval '7 days')
  ) then
    raise exception 'Too many proposals' using errcode = 'DF010';
  end if;
  if private.class_exists(clean_class) then
    raise exception 'This class already exists' using errcode = 'DF009';
  end if;
  insert into public.proposals
    (kind, class_name, level, subjects, message, proposed_by, display_name)
  values (
    'class', clean_class, private.clean_line(propose_class.level),
    private.clean_subjects(propose_class.subjects, 0, 12),
    private.clean_line(propose_class.message), me, clean_name
  );
end;
$$;

-- Only for the class of the person who proposes.
create function public.propose_subject(name text, semester smallint, message text) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  me uuid := auth.uid();
  my_class uuid := private.my_class();
begin
  if me is null or my_class is null then
    raise exception 'Only members can do this' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(me::text, 2));
  if (
    select count(*) filter (where p.status = 'waiting') >= 3
      or count(*) filter (where p.created_at > now() - interval '1 day') >= 5
    from public.proposals p where p.proposed_by = me and p.kind = 'subject'
  ) then
    raise exception 'Too many proposals' using errcode = 'DF010';
  end if;
  if exists (
    select 1 from public.subjects s
    where s.class_id = my_class and not s.hidden
      and lower(s.name) = lower(private.clean_line(propose_subject.name))
  ) then
    raise exception 'This subject already exists' using errcode = 'DF009';
  end if;
  insert into public.proposals (kind, class_id, subjects, message, proposed_by, display_name)
  values (
    'subject', my_class,
    private.clean_subjects(jsonb_build_array(jsonb_build_object(
      'name', propose_subject.name, 'semester', propose_subject.semester
    )), 1, 1),
    private.clean_line(propose_subject.message), me,
    (select p.display_name from public.profiles p where p.id = me)
  );
end;
$$;

-- What I proposed: what waits, and the answers of the last 30 days.
create function public.my_proposals() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', p.id, 'kind', p.kind, 'class_name', p.class_name, 'subjects', p.subjects,
    'status', p.status, 'reason', p.reason, 'created_at', p.created_at
  ) order by p.created_at desc), '[]')
  from public.proposals p
  where p.proposed_by = (select auth.uid()) and (
    p.status = 'waiting'
    or (p.status in ('approved', 'refused') and p.decided_at > now() - interval '30 days')
  );
$$;

create function public.withdraw_proposal(proposal_id uuid) returns void
language plpgsql volatile security definer set search_path = ''
as $$
begin
  -- The line stays, so that withdrawing does not cancel the limit.
  update public.proposals p set status = 'withdrawn', decided_at = now()
  where p.id = withdraw_proposal.proposal_id and p.proposed_by = auth.uid()
    and p.status = 'waiting';
  if not found then
    raise exception 'This proposal changed' using errcode = 'DF003';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. The admin decides
-- ---------------------------------------------------------------------------
-- The email address is only for the admin, only for a class that waits: to send its code.
create function public.admin_proposals() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.require_admin();
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', p.id, 'kind', p.kind, 'level', p.level, 'subjects', p.subjects,
      'class_name', coalesce(p.class_name, c.name), 'message', p.message,
      'proposed_by', p.display_name, 'created_at', p.created_at,
      'will_join', p.kind = 'class' and not exists (
        select 1 from public.memberships m where m.user_id = p.proposed_by
      ),
      'email', case when p.kind = 'class' then (
        select u.email from auth.users u where u.id = p.proposed_by
      ) end
    ) order by p.created_at), '[]')
    from public.proposals p left join public.classes c on c.id = p.class_id
    where p.status = 'waiting'
  );
end;
$$;

-- The waiting proposal, locked until the end of the decision, or an error.
create function private.waiting_proposal(proposal_id uuid, kind text) returns public.proposals
language plpgsql volatile security definer set search_path = ''
as $$
declare
  found_proposal public.proposals;
begin
  select * into found_proposal from public.proposals p
  where p.id = waiting_proposal.proposal_id and p.status = 'waiting'
    and p.kind = coalesce(waiting_proposal.kind, p.kind)
  for update;
  if found_proposal.id is null then
    raise exception 'This proposal changed' using errcode = 'DF003';
  end if;
  return found_proposal;
end;
$$;
revoke execute on function private.waiting_proposal(uuid, text) from public, anon, authenticated;

-- The admin can correct every value first.
-- subjects: [{"name", "semester", "slug", "file_code"}]
create function public.admin_approve_class(
  proposal_id uuid, class_name text, level text, subjects jsonb, code text, expires_on date
) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  proposal public.proposals;
  item jsonb;
  new_class uuid;
begin
  perform private.require_admin();
  proposal := private.waiting_proposal(admin_approve_class.proposal_id, 'class');
  perform private.clean_subjects(admin_approve_class.subjects, 0, 12);
  if coalesce(char_length(private.clean_line(admin_approve_class.class_name)), 0)
       not between 2 and 40
     or coalesce(char_length(private.clean_line(admin_approve_class.level)), 0)
       not between 1 and 20 then
    raise exception 'Bad name' using errcode = '23514';
  end if;
  if private.class_exists(admin_approve_class.class_name) then
    raise exception 'This class already exists' using errcode = 'DF009';
  end if;

  insert into public.classes (name, level) values (
    private.clean_line(admin_approve_class.class_name),
    private.clean_line(admin_approve_class.level)
  ) returning id into new_class;
  for item in select value from jsonb_array_elements(admin_approve_class.subjects) loop
    perform private.add_subject(
      new_class, item ->> 'name', item ->> 'slug', item ->> 'file_code',
      (item ->> 'semester')::smallint, false
    );
  end loop;
  perform private.replace_class_code(
    new_class, admin_approve_class.code, admin_approve_class.expires_on
  );

  -- The admin is in every class.
  insert into public.memberships (class_id, user_id)
  select new_class, p.id from public.profiles p where p.role = 'admin';
  -- One class per person: somebody who already has a class stays there.
  if not exists (
    select 1 from public.memberships m where m.user_id = proposal.proposed_by
  ) then
    insert into public.profiles (id, display_name)
    values (proposal.proposed_by, proposal.display_name)
    on conflict (id) do update set display_name = excluded.display_name;
    insert into public.memberships (class_id, user_id) values (new_class, proposal.proposed_by);
  end if;

  update public.proposals p set
    status = 'approved', class_id = new_class, decided_by = auth.uid(), decided_at = now(),
    class_name = private.clean_line(admin_approve_class.class_name)
  where p.id = proposal.id;
end;
$$;

create function public.admin_approve_subject(
  proposal_id uuid, name text, slug text, file_code text, semester smallint
) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  proposal public.proposals;
begin
  perform private.require_admin();
  proposal := private.waiting_proposal(admin_approve_subject.proposal_id, 'subject');
  perform private.add_subject(
    proposal.class_id, admin_approve_subject.name, admin_approve_subject.slug,
    admin_approve_subject.file_code, admin_approve_subject.semester, false
  );
  update public.proposals p set
    status = 'approved', decided_by = auth.uid(), decided_at = now(),
    subjects = jsonb_build_array(jsonb_build_object(
      'name', private.clean_line(admin_approve_subject.name),
      'semester', admin_approve_subject.semester
    ))
  where p.id = proposal.id;
end;
$$;

create function public.admin_refuse_proposal(proposal_id uuid, reason text) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  proposal public.proposals;
begin
  perform private.require_admin();
  proposal := private.waiting_proposal(admin_refuse_proposal.proposal_id, null);
  update public.proposals p set
    status = 'refused', reason = private.clean_reason(admin_refuse_proposal.reason),
    decided_by = auth.uid(), decided_at = now()
  where p.id = proposal.id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 9. Who can call the new functions
-- ---------------------------------------------------------------------------
revoke execute on function public.admin_overview(uuid)
  from public, anon, authenticated;
grant execute on function public.admin_overview(uuid) to authenticated;
revoke execute on function public.admin_save_subject(uuid, text, text, text, smallint, boolean, uuid)
  from public, anon, authenticated;
grant execute on function public.admin_save_subject(uuid, text, text, text, smallint, boolean, uuid) to authenticated;
revoke execute on function public.admin_set_class_code(text, date, uuid)
  from public, anon, authenticated;
grant execute on function public.admin_set_class_code(text, date, uuid) to authenticated;
revoke execute on function public.admin_remove_member(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.admin_remove_member(uuid, uuid) to authenticated;
revoke execute on function public.propose_class(text, text, text, jsonb, text)
  from public, anon, authenticated;
grant execute on function public.propose_class(text, text, text, jsonb, text) to authenticated;
revoke execute on function public.propose_subject(text, smallint, text)
  from public, anon, authenticated;
grant execute on function public.propose_subject(text, smallint, text) to authenticated;
revoke execute on function public.my_proposals()
  from public, anon, authenticated;
grant execute on function public.my_proposals() to authenticated;
revoke execute on function public.withdraw_proposal(uuid)
  from public, anon, authenticated;
grant execute on function public.withdraw_proposal(uuid) to authenticated;
revoke execute on function public.admin_proposals()
  from public, anon, authenticated;
grant execute on function public.admin_proposals() to authenticated;
revoke execute on function public.admin_approve_class(uuid, text, text, jsonb, text, date)
  from public, anon, authenticated;
grant execute on function public.admin_approve_class(uuid, text, text, jsonb, text, date) to authenticated;
revoke execute on function public.admin_approve_subject(uuid, text, text, text, smallint)
  from public, anon, authenticated;
grant execute on function public.admin_approve_subject(uuid, text, text, text, smallint) to authenticated;
revoke execute on function public.admin_refuse_proposal(uuid, text)
  from public, anon, authenticated;
grant execute on function public.admin_refuse_proposal(uuid, text) to authenticated;

commit;
