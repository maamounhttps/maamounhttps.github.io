-- Phase 5: the wanted board. Members ask for missing documents.
begin;

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------
create table public.requests (
  id uuid primary key default gen_random_uuid(),
  subject_id uuid not null references public.subjects (id) on delete cascade,
  type text not null check (type in ('cours', 'td', 'tp', 'examen', 'resume')),
  number smallint check (number between 1 and 99),
  academic_year text not null check (
    academic_year ~ '^20[0-9]{2}-20[0-9]{2}$'
    and right(academic_year, 4)::integer = left(academic_year, 4)::integer + 1
  ),
  note text check (char_length(note) <= 200),
  requested_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  -- Only for a request without a number: the document that somebody confirmed.
  found_document_id uuid references public.documents (id) on delete set null,
  found_at timestamptz,
  -- Only when a reviewer closed an unsuitable request.
  closed_by uuid references public.profiles (id) on delete set null,
  closed_at timestamptz,
  close_reason text check (char_length(close_reason) <= 1000)
);
-- The same request cannot be open twice. Without a number, the note makes the difference:
-- "chapter 1" and "chapter 2" are two requests.
create unique index requests_same_idx on public.requests (
  subject_id, type, academic_year, coalesce(number, 0),
  (case when number is null then lower(coalesce(note, '')) else '' end)
) where closed_at is null;
create index requests_person_idx on public.requests (requested_by);

-- "Me too". The person who asks has a vote too, so the number of votes is the number of people.
create table public.request_votes (
  request_id uuid not null references public.requests (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (request_id, user_id)
);
create index request_votes_person_idx on public.request_votes (user_id);

-- No policy and no grant: the website uses only the functions below.
alter table public.requests enable row level security;
alter table public.request_votes enable row level security;
revoke all on public.requests from anon, authenticated;
revoke all on public.request_votes from anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Helpers. The website cannot call them.
-- ---------------------------------------------------------------------------
-- The published document that answers a request, or null.
-- It is searched every time and never stored as "found": when a document is removed,
-- restored or replaced, the request is always right without doing anything.
create function private.request_answer(target_request uuid) returns uuid
language sql stable security definer set search_path = ''
as $$
  select d.id
  from public.requests r
  join public.documents d on d.status = 'approved' and (
    (
      r.number is not null and d.number = r.number and d.subject_id = r.subject_id
      and d.type = r.type and d.academic_year = r.academic_year
    )
    -- A newer version of the confirmed document is right too.
    or d.id in (select private.all_versions(r.found_document_id))
  )
  where r.id = target_request
  order by d.version desc, d.reviewed_at desc
  limit 1;
$$;

-- Waiting for a document: not closed, not found, and somebody wanted it in the last 6 months.
create function private.request_is_open(target_request uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.requests r
    where r.id = target_request and r.closed_at is null
      and private.request_answer(r.id) is null
      and exists (
        select 1 from public.request_votes v
        where v.request_id = r.id and v.created_at > now() - interval '6 months'
      )
  );
$$;

revoke execute on function private.request_answer(uuid) from public, anon, authenticated;
revoke execute on function private.request_is_open(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. What members read
-- ---------------------------------------------------------------------------
create function public.open_request_count() returns integer
language sql stable security definer set search_path = ''
as $$
  select count(*)::integer from public.requests r
  where private.can_send_to(r.subject_id) and private.request_is_open(r.id);
$$;

-- Members never receive names. "asked_by" is filled in for reviewers only.
create function public.list_requests() returns jsonb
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
      select r.*, s.name as subject_name, s.slug, p.display_name as asked_by, a.answer_id,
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

-- ---------------------------------------------------------------------------
-- 4. What members do
-- ---------------------------------------------------------------------------
-- Asks for a document. An identical request receives a "me too" instead.
-- Error codes: DF007 = already online, DF008 = 5 open requests already.
create function public.ask_for_document(
  subject_id uuid, type text, number smallint, academic_year text, note text
) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  me uuid := auth.uid();
  clean_note text := nullif(btrim(regexp_replace(
    coalesce(ask_for_document.note, ''), '\s+', ' ', 'g')), '');
  request_id uuid;
begin
  if me is null or not private.can_send_to(ask_for_document.subject_id) then
    raise exception 'You cannot ask in this subject' using errcode = '42501';
  end if;
  -- One at a time, so that two identical requests become one, and nobody passes the limit.
  perform pg_advisory_xact_lock(hashtextextended('daftari requests', 0));

  select r.id into request_id
  from public.requests r
  where r.closed_at is null
    and r.subject_id = ask_for_document.subject_id and r.type = ask_for_document.type
    and r.academic_year = ask_for_document.academic_year
    and r.number is not distinct from ask_for_document.number
    and (r.number is not null or lower(coalesce(r.note, '')) = lower(coalesce(clean_note, '')));

  if private.request_answer(request_id) is not null or exists (
    select 1 from public.documents d
    where d.status = 'approved' and d.subject_id = ask_for_document.subject_id
      and d.type = ask_for_document.type and d.number = ask_for_document.number
      and d.academic_year = ask_for_document.academic_year
  ) then
    raise exception 'This document is already online' using errcode = 'DF007';
  end if;

  if request_id is null then
    if (
      select count(*) from public.requests r
      where r.requested_by = me and private.request_is_open(r.id)
    ) >= 5 then
      raise exception 'Too many open requests' using errcode = 'DF008';
    end if;
    insert into public.requests (subject_id, type, number, academic_year, note, requested_by)
    values (
      ask_for_document.subject_id, ask_for_document.type, ask_for_document.number,
      ask_for_document.academic_year, clean_note, me
    ) returning id into request_id;
  end if;
  -- Asking again counts as new interest, so the 6 months start again.
  insert into public.request_votes (request_id, user_id) values (request_id, me)
  on conflict on constraint request_votes_pkey do update set created_at = now();
end;
$$;

-- "Me too", or not any more. When nobody wants it, the request disappears.
create function public.want_document(request_id uuid, wanted boolean) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  me uuid := auth.uid();
begin
  perform pg_advisory_xact_lock(hashtextextended('daftari requests', 0));
  if me is null or not exists (
    select 1 from public.requests r
    where r.id = want_document.request_id and private.can_send_to(r.subject_id)
      and private.request_is_open(r.id)
  ) then
    raise exception 'This request changed' using errcode = 'DF003';
  end if;

  if want_document.wanted then
    insert into public.request_votes (request_id, user_id)
    values (want_document.request_id, me) on conflict do nothing;
    return;
  end if;
  delete from public.request_votes v
  where v.request_id = want_document.request_id and v.user_id = me;
  -- The request stays for the others, but it is not mine any more.
  update public.requests r set requested_by = null
  where r.id = want_document.request_id and r.requested_by = me;
  delete from public.requests r
  where r.id = want_document.request_id and not exists (
    select 1 from public.request_votes v where v.request_id = r.id
  );
end;
$$;

-- "This is the right document", for a request without a number.
-- By the person who asked, or a reviewer.
create function public.confirm_answer(request_id uuid, document_id uuid) returns void
language plpgsql volatile security definer set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('daftari requests', 0));
  update public.requests r set found_document_id = d.id, found_at = now()
  from public.documents d
  where r.id = confirm_answer.request_id and d.id = confirm_answer.document_id
    and r.number is null and d.status = 'approved' and d.subject_id = r.subject_id
    and d.type = r.type and d.academic_year = r.academic_year
    and private.can_send_to(r.subject_id) and private.request_is_open(r.id)
    and (r.requested_by = auth.uid() or private.has_role(array['moderator', 'admin']));
  if not found then
    raise exception 'This request changed' using errcode = 'DF003';
  end if;
end;
$$;

-- A reviewer closes an unsuitable request. The person who asked reads the reason.
create function public.close_request(request_id uuid, reason text) returns void
language plpgsql volatile security definer set search_path = ''
as $$
begin
  perform private.require_reviewer();
  perform pg_advisory_xact_lock(hashtextextended('daftari requests', 0));
  update public.requests r set
    closed_at = now(), closed_by = auth.uid(),
    close_reason = private.clean_reason(close_request.reason)
  where r.id = close_request.request_id and private.request_is_open(r.id);
  if not found then
    raise exception 'This request changed' using errcode = 'DF003';
  end if;
end;
$$;

revoke execute on function public.open_request_count() from public, anon, authenticated;
revoke execute on function public.list_requests() from public, anon, authenticated;
revoke execute on function public.ask_for_document(uuid, text, smallint, text, text)
  from public, anon, authenticated;
revoke execute on function public.want_document(uuid, boolean) from public, anon, authenticated;
revoke execute on function public.confirm_answer(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.close_request(uuid, text) from public, anon, authenticated;
grant execute on function public.open_request_count() to authenticated;
grant execute on function public.list_requests() to authenticated;
grant execute on function public.ask_for_document(uuid, text, smallint, text, text)
  to authenticated;
grant execute on function public.want_document(uuid, boolean) to authenticated;
grant execute on function public.confirm_answer(uuid, uuid) to authenticated;
grant execute on function public.close_request(uuid, text) to authenticated;

commit;
