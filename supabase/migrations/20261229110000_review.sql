-- Phase 3: reviewers decide, members report problems.
begin;

-- ---------------------------------------------------------------------------
-- 1. Reports
-- ---------------------------------------------------------------------------
create table public.reports (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents (id) on delete cascade,
  reported_by uuid references public.profiles (id) on delete set null,
  reason text not null check (reason in (
    'wrong_details', 'unreadable', 'duplicate', 'no_permission', 'personal_info', 'other'
  )),
  details text check (char_length(details) <= 500),
  -- kept = the document stays, removed = the report was right.
  status text not null default 'open' check (status in ('open', 'kept', 'removed')),
  handled_by uuid references public.profiles (id) on delete set null,
  handled_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index reports_one_open_idx on public.reports (document_id, reported_by)
  where status = 'open';
create index reports_person_idx on public.reports (reported_by, created_at);

-- No policy and no grant: the website reads reports only through the functions below.
alter table public.reports enable row level security;
revoke all on public.reports from anon, authenticated;

-- New action: "keep", when a reported document was not hidden and stays online.
alter table public.review_log drop constraint review_log_action_check;
alter table public.review_log add constraint review_log_action_check check (
  action in ('approve', 'request_changes', 'reject', 'archive', 'hide', 'restore', 'keep')
);

-- ---------------------------------------------------------------------------
-- 2. Helpers. The website cannot call them.
-- ---------------------------------------------------------------------------
create function private.require_reviewer() returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  if auth.uid() is null or not private.has_role(array['moderator', 'admin']) then
    raise exception 'Only reviewers can do this' using errcode = '42501';
  end if;
end;
$$;

-- A moderator never decides about their own document. The admin can.
create function private.can_decide(sender uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select sender is distinct from (select auth.uid()) or private.has_role(array['admin']);
$$;

-- All the versions of a document: up to the first one, then down to every later one.
create function private.all_versions(target_document uuid) returns setof uuid
language sql stable security definer set search_path = ''
as $$
  with recursive older as (
    select d.id, d.replaces_id from public.documents d where d.id = target_document
    union
    select d.id, d.replaces_id from public.documents d join older o on d.id = o.replaces_id
  ), family as (
    select o.id from older o where o.replaces_id is null
    union
    select d.id from public.documents d join family f on d.replaces_id = f.id
  )
  select f.id from family f;
$$;

-- A clean reason, or an error.
create function private.clean_reason(reason text) returns text
language plpgsql immutable set search_path = ''
as $$
begin
  if char_length(btrim(coalesce(reason, ''))) not between 3 and 1000 then
    raise exception 'A reason is needed (3 to 1000 characters)' using errcode = '23514';
  end if;
  return btrim(reason);
end;
$$;

revoke execute on function private.require_reviewer() from public, anon, authenticated;
revoke execute on function private.can_decide(uuid) from public, anon, authenticated;
revoke execute on function private.all_versions(uuid) from public, anon, authenticated;
revoke execute on function private.clean_reason(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Decisions
-- ---------------------------------------------------------------------------
-- Error codes: DF002 = this file is already published,
-- DF003 = the document or the report changed, or somebody else already decided.
-- seen_file_path: the file that the reviewer really read.
create function public.review_document(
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
  if not private.can_decide(doc.uploaded_by) then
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

    if exists (
      select 1 from public.documents d where d.file_hash = doc.file_hash and d.status = 'approved'
    ) then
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

-- Any member reports a published document. Returns true if it is hidden until a decision.
-- Error codes: DF004 = 3 reports in one day, DF005 = already reported by this person.
create function public.report_document(document_id uuid, reason text, details text)
returns boolean
language plpgsql volatile security definer set search_path = ''
as $$
declare
  me uuid := auth.uid();
  clean_details text := nullif(btrim(coalesce(report_document.details, '')), '');
  hides boolean;
begin
  if me is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('daftari review', 0));

  if not private.can_read_published(report_document.document_id) then
    raise exception 'This document cannot be reported' using errcode = '42501';
  end if;
  if report_document.reason = 'other' and clean_details is null then
    raise exception 'Describe the problem' using errcode = '23514';
  end if;
  if exists (
    select 1 from public.reports r
    where r.document_id = report_document.document_id and r.reported_by = me
      and r.status = 'open'
  ) then
    raise exception 'Already reported' using errcode = 'DF005';
  end if;
  if (
    select count(*) from public.reports r
    where r.reported_by = me and r.created_at > now() - interval '1 day'
  ) >= 3 then
    raise exception 'Too many reports today' using errcode = 'DF004';
  end if;

  -- After an unfounded report, the same person cannot hide the same document again.
  hides := report_document.reason in ('no_permission', 'personal_info') and not exists (
    select 1 from public.reports r
    where r.document_id = report_document.document_id and r.reported_by = me
      and r.status = 'kept'
  );

  insert into public.reports (document_id, reported_by, reason, details)
  values (report_document.document_id, me, report_document.reason, clean_details);

  if hides then
    update public.documents d set status = 'hidden' where d.id = report_document.document_id;
    -- No actor: nobody decided, the rule did it.
    insert into public.review_log (document_id, action, reason)
    values (report_document.document_id, 'hide', report_document.reason);
  end if;
  return hides;
end;
$$;

-- decision: "keep" the document, or "remove" it (the sender sees the reason).
create function public.handle_report(report_id uuid, decision text, reason text) returns void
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
  if not private.can_decide(doc.uploaded_by) then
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
    if exists (
      select 1 from public.documents d where d.file_hash = doc.file_hash and d.status = 'approved'
    ) then
      raise exception 'This file is already published' using errcode = 'DF002';
    end if;
    update public.documents d set status = 'approved' where d.id = doc.id;
    insert into public.review_log (document_id, actor_id, action) values (doc.id, me, 'restore');
  else
    insert into public.review_log (document_id, actor_id, action) values (doc.id, me, 'keep');
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. What reviewers read
-- ---------------------------------------------------------------------------
create function public.review_queue() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.require_reviewer();
  return jsonb_build_object(
    'documents', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', d.id, 'title', d.title, 'type', d.type, 'number', d.number,
        'academic_year', d.academic_year, 'subject_name', s.name,
        'sender', p.display_name, 'submitted_at', d.submitted_at,
        'is_new_version', d.replaces_id is not null
      ) order by d.submitted_at), '[]')
      from public.documents d
      join public.subjects s on s.id = d.subject_id
      left join public.profiles p on p.id = d.uploaded_by
      where d.status = 'pending'
    ),
    'reports', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', r.id, 'document_id', d.id, 'title', d.title, 'subject_name', s.name,
        'document_status', d.status, 'reason', r.reason, 'details', r.details,
        'reporter', p.display_name, 'created_at', r.created_at,
        'can_decide', private.can_decide(d.uploaded_by)
      ) order by r.created_at), '[]')
      from public.reports r
      join public.documents d on d.id = r.document_id
      join public.subjects s on s.id = d.subject_id
      left join public.profiles p on p.id = r.reported_by
      where r.status = 'open'
    )
  );
end;
$$;

-- What a reviewer needs to know before deciding.
create function public.review_details(document_id uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  doc public.documents;
begin
  perform private.require_reviewer();
  select * into doc from public.documents d where d.id = review_details.document_id;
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
      where d.id <> doc.id and (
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

revoke execute on function public.review_document(uuid, text, text, text)
  from public, anon, authenticated;
revoke execute on function public.report_document(uuid, text, text)
  from public, anon, authenticated;
revoke execute on function public.handle_report(uuid, text, text)
  from public, anon, authenticated;
revoke execute on function public.review_queue() from public, anon, authenticated;
revoke execute on function public.review_details(uuid) from public, anon, authenticated;
grant execute on function public.review_document(uuid, text, text, text) to authenticated;
grant execute on function public.report_document(uuid, text, text) to authenticated;
grant execute on function public.handle_report(uuid, text, text) to authenticated;
grant execute on function public.review_queue() to authenticated;
grant execute on function public.review_details(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Command for the SQL Editor only. The website cannot call it.
-- ---------------------------------------------------------------------------
create function private.set_moderator(email text, is_moderator boolean) returns text
language plpgsql volatile set search_path = ''
as $$
declare
  new_role text := case when is_moderator then 'moderator' else 'student' end;
begin
  update public.profiles p set role = new_role
  from auth.users u
  where u.id = p.id and lower(u.email) = lower(btrim(set_moderator.email)) and p.role <> 'admin';
  if not found then
    raise exception 'No member with this email, or this person is the admin';
  end if;
  return 'New role: ' || new_role;
end;
$$;
revoke execute on function private.set_moderator(text, boolean) from public, anon, authenticated;

commit;
