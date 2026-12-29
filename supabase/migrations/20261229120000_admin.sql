-- Phase 4: the admin page. Every function checks the role itself.
begin;

-- New action: "reopen", when a rejected document goes back to the queue.
alter table public.review_log drop constraint review_log_action_check;
alter table public.review_log add constraint review_log_action_check check (
  action in (
    'approve', 'request_changes', 'reject', 'archive', 'hide', 'restore', 'keep', 'reopen'
  )
);

-- ---------------------------------------------------------------------------
-- 1. Helpers
-- ---------------------------------------------------------------------------
create function private.require_admin() returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  if auth.uid() is null or not private.has_role(array['admin']) then
    raise exception 'Only the admin can do this' using errcode = '42501';
  end if;
end;
$$;

-- The admin's class. There is one class today.
create function private.my_class() returns uuid
language sql stable security definer set search_path = ''
as $$
  select m.class_id from public.memberships m
  where m.user_id = (select auth.uid()) order by m.joined_at limit 1;
$$;

-- A document that nobody needs any more: rejected, replaced, or removed by a reviewer.
-- A document hidden by a report still waits for a decision, so its file must stay.
create function private.is_finished(target_document uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.documents d
    where d.id = target_document and d.status in ('rejected', 'archived', 'hidden')
      and not exists (
        select 1 from public.reports r where r.document_id = d.id and r.status = 'open'
      )
  );
$$;

create function private.can_free_file(target_path text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select private.has_role(array['admin']) and exists (
    select 1 from public.documents d
    where d.file_path = target_path and private.is_finished(d.id)
  );
$$;

revoke execute on function private.require_admin() from public, anon, authenticated;
revoke execute on function private.my_class() from public, anon, authenticated;
revoke execute on function private.is_finished(uuid) from public, anon, authenticated;
revoke execute on function private.can_free_file(text) from public, anon, authenticated;
grant execute on function private.can_free_file(text) to authenticated;

-- The document and its history stay. Only the file is deleted, through Storage.
create policy "documents: admin frees space" on storage.objects
  for delete to authenticated
  using (bucket_id = 'documents' and private.can_free_file(name));

-- ---------------------------------------------------------------------------
-- 2. What the admin page shows
-- ---------------------------------------------------------------------------
create function public.admin_overview() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.require_admin();
  return jsonb_build_object(
    'subjects', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', s.id, 'semester', s.semester, 'name', s.name, 'file_code', s.file_code,
        'hidden', s.hidden,
        'documents', (select count(*) from public.documents d where d.subject_id = s.id)
      ) order by s.semester, s.sort_order, s.name), '[]')
      from public.subjects s where s.class_id = private.my_class()
    ),
    'code_expires_at', (
      select c.expires_at from public.class_codes c
      where c.class_id = private.my_class() and c.active
    ),
    'members', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', p.id, 'display_name', p.display_name, 'role', p.role, 'joined_at', m.joined_at
      ) order by p.role, p.display_name), '[]')
      from public.memberships m join public.profiles p on p.id = m.user_id
      where m.class_id = private.my_class()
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
        'id', d.id, 'title', d.title, 'subject_name', s.name, 'status', d.status,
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

-- ---------------------------------------------------------------------------
-- 3. Subjects
-- ---------------------------------------------------------------------------
-- Without subject_id: adds a subject, at the end of its semester.
-- With it: changes the subject. The slug never changes, so that old links still work.
create function public.admin_save_subject(
  subject_id uuid, name text, slug text, file_code text, semester smallint, hidden boolean
) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  my_class uuid := private.my_class();
begin
  perform private.require_admin();
  if admin_save_subject.subject_id is null then
    insert into public.subjects (class_id, name, slug, file_code, semester, hidden, sort_order)
    values (
      my_class, btrim(admin_save_subject.name), admin_save_subject.slug,
      admin_save_subject.file_code, admin_save_subject.semester, admin_save_subject.hidden,
      (select coalesce(max(s.sort_order), 0) + 1 from public.subjects s
       where s.class_id = my_class)
    );
    return;
  end if;
  update public.subjects s set
    name = btrim(admin_save_subject.name), file_code = admin_save_subject.file_code,
    semester = admin_save_subject.semester, hidden = admin_save_subject.hidden
  where s.id = admin_save_subject.subject_id and s.class_id = my_class;
  if not found then
    raise exception 'Unknown subject' using errcode = '42501';
  end if;
end;
$$;

-- The subjects in the wanted order.
create function public.admin_order_subjects(subject_ids uuid[]) returns void
language plpgsql volatile security definer set search_path = ''
as $$
begin
  perform private.require_admin();
  update public.subjects s set sort_order = wanted.position
  from unnest(admin_order_subjects.subject_ids) with ordinality as wanted (id, position)
  where s.id = wanted.id and s.class_id = private.my_class();
end;
$$;

-- Refused by the foreign key if the subject contains documents.
create function public.admin_delete_subject(subject_id uuid) returns void
language plpgsql volatile security definer set search_path = ''
as $$
begin
  perform private.require_admin();
  delete from public.subjects s
  where s.id = admin_delete_subject.subject_id and s.class_id = private.my_class();
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Class code and members
-- ---------------------------------------------------------------------------
create function public.admin_set_class_code(code text, expires_on date) returns void
language plpgsql volatile security definer set search_path = ''
as $$
begin
  perform private.require_admin();
  if upper(btrim(coalesce(admin_set_class_code.code, ''))) !~ '^[A-Z0-9-]{10,64}$'
     or admin_set_class_code.expires_on is null
     or admin_set_class_code.expires_on <= current_date then
    raise exception 'Bad code or date' using errcode = '23514';
  end if;
  perform private.set_class_code(
    (select c.name from public.classes c where c.id = private.my_class()),
    admin_set_class_code.code, admin_set_class_code.expires_on
  );
end;
$$;

-- Moderator or student. It can neither create an admin nor change one.
create function public.admin_set_moderator(member_id uuid, is_moderator boolean) returns void
language plpgsql volatile security definer set search_path = ''
as $$
begin
  perform private.require_admin();
  update public.profiles p set
    role = case when admin_set_moderator.is_moderator then 'moderator' else 'student' end
  where p.id = admin_set_moderator.member_id and p.role <> 'admin'
    and exists (
      select 1 from public.memberships m
      where m.user_id = p.id and m.class_id = private.my_class()
    );
  if not found then
    raise exception 'This role cannot be changed' using errcode = '42501';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Undo
-- ---------------------------------------------------------------------------
-- A rejected document goes back to the queue. A removed or replaced one goes back online.
-- Error codes: DF002 = this file is already published, DF003 = the document changed,
-- DF006 = another version is online, P0002 = the file was deleted.
create function public.admin_restore_document(document_id uuid) returns void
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
  if exists (
    select 1 from public.documents d where d.file_hash = doc.file_hash and d.status = 'approved'
  ) then
    raise exception 'This file is already published' using errcode = 'DF002';
  end if;
  update public.documents d set
    status = 'approved', review_reason = null, reviewed_by = auth.uid(), reviewed_at = now()
  where d.id = doc.id;
  insert into public.review_log (document_id, actor_id, action)
  values (doc.id, auth.uid(), 'restore');
end;
$$;

revoke execute on function public.admin_overview() from public, anon, authenticated;
revoke execute on function public.admin_save_subject(uuid, text, text, text, smallint, boolean)
  from public, anon, authenticated;
revoke execute on function public.admin_order_subjects(uuid[]) from public, anon, authenticated;
revoke execute on function public.admin_delete_subject(uuid) from public, anon, authenticated;
revoke execute on function public.admin_set_class_code(text, date)
  from public, anon, authenticated;
revoke execute on function public.admin_set_moderator(uuid, boolean)
  from public, anon, authenticated;
revoke execute on function public.admin_restore_document(uuid) from public, anon, authenticated;
grant execute on function public.admin_overview() to authenticated;
grant execute on function public.admin_save_subject(uuid, text, text, text, smallint, boolean)
  to authenticated;
grant execute on function public.admin_order_subjects(uuid[]) to authenticated;
grant execute on function public.admin_delete_subject(uuid) to authenticated;
grant execute on function public.admin_set_class_code(text, date) to authenticated;
grant execute on function public.admin_set_moderator(uuid, boolean) to authenticated;
grant execute on function public.admin_restore_document(uuid) to authenticated;

commit;
