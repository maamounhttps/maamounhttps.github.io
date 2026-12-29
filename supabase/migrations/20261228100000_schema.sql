-- Phase 1, file 1 of 3: tables, functions and access rules.
-- "begin ... commit" means: everything works, or nothing is changed.
begin;

-- ---------------------------------------------------------------------------
-- 1. Close everything first
-- ---------------------------------------------------------------------------
-- Supabase can give the website access to every new table and function.
-- We remove that, then open only what is needed, one line at a time.
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke execute on functions from anon, authenticated;
alter default privileges revoke execute on functions from public;

create extension if not exists pgcrypto with schema extensions;

-- Functions in "private" cannot be called from the website's API.
create schema private;
grant usage on schema private to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Tables
-- ---------------------------------------------------------------------------
create table public.classes (
  id uuid primary key default gen_random_uuid(),
  level text not null,
  name text not null unique,
  created_at timestamptz not null default now()
);

-- Created when a person joins with the class code, not at sign-in.
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(display_name) between 2 and 40),
  role text not null default 'student' check (role in ('student', 'moderator', 'admin')),
  created_at timestamptz not null default now()
);

create table public.memberships (
  class_id uuid not null references public.classes (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (class_id, user_id)
);
create index memberships_user_idx on public.memberships (user_id);

create table public.class_codes (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes (id) on delete cascade,
  code_hash text not null,
  active boolean not null default true,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create unique index class_codes_one_active_idx on public.class_codes (class_id) where active;

-- Wrong codes only, to limit guessing.
create table public.join_attempts (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  attempted_at timestamptz not null default now()
);
create index join_attempts_user_idx on public.join_attempts (user_id, attempted_at);

create table public.subjects (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes (id) on delete restrict,
  semester smallint not null check (semester between 1 and 6),
  name text not null check (char_length(name) between 1 and 80),
  slug text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  file_code text not null check (file_code ~ '^[A-Za-z0-9]{1,20}$'), -- used in download names
  sort_order integer not null default 0,
  hidden boolean not null default false,
  unique (class_id, slug)
);

create table public.documents (
  id uuid primary key default gen_random_uuid(),
  -- "restrict": a subject that contains documents cannot be deleted.
  subject_id uuid not null references public.subjects (id) on delete restrict,
  type text not null check (type in ('cours', 'td', 'tp', 'examen', 'resume')),
  number smallint check (number between 1 and 99),
  title text not null check (char_length(btrim(title)) between 2 and 120),
  academic_year text not null check (
    academic_year ~ '^20[0-9]{2}-20[0-9]{2}$'
    and right(academic_year, 4)::integer = left(academic_year, 4)::integer + 1
  ),
  has_solution boolean not null default false,
  sharing_basis text not null
    check (sharing_basis in ('own_work', 'author_permission', 'open_license')),
  status text not null default 'pending'
    check (status in ('pending', 'needs_changes', 'approved', 'rejected', 'archived', 'hidden')),
  version integer not null default 1 check (version >= 1),
  replaces_id uuid references public.documents (id) on delete set null,
  file_path text not null unique,
  file_hash text not null check (file_hash ~ '^[0-9a-f]{64}$'),
  file_size integer not null check (file_size between 1 and 10485760),
  page_count integer check (page_count between 1 and 2000),
  uploaded_by uuid references public.profiles (id) on delete set null,
  reviewed_by uuid references public.profiles (id) on delete set null,
  review_reason text check (char_length(review_reason) <= 1000),
  submitted_at timestamptz not null default now(),
  reviewed_at timestamptz
);
create index documents_folder_idx on public.documents (subject_id, status, type, academic_year);
create index documents_uploaded_by_idx on public.documents (uploaded_by);
-- The same file cannot be published twice.
create unique index documents_approved_hash_idx on public.documents (file_hash)
  where status = 'approved';

create table public.review_log (
  id bigint generated always as identity primary key,
  document_id uuid references public.documents (id) on delete set null,
  actor_id uuid references public.profiles (id) on delete set null,
  action text not null
    check (action in ('approve', 'request_changes', 'reject', 'archive', 'hide', 'restore')),
  reason text check (char_length(reason) <= 1000),
  created_at timestamptz not null default now()
);
create index review_log_document_idx on public.review_log (document_id);

-- ---------------------------------------------------------------------------
-- 3. Row Level Security: with no policy, nobody can read or write a row
-- ---------------------------------------------------------------------------
alter table public.classes enable row level security;
alter table public.profiles enable row level security;
alter table public.memberships enable row level security;
alter table public.class_codes enable row level security;
alter table public.join_attempts enable row level security;
alter table public.subjects enable row level security;
alter table public.documents enable row level security;
alter table public.review_log enable row level security;

-- In case these tables received automatic access when they were created.
revoke all on all tables in schema public from anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Questions that the rules ask
-- ---------------------------------------------------------------------------
-- "security definer" lets a function read tables that the user cannot read.
-- The empty search_path forces full names, so nobody can swap a table for a fake one.
create function private.has_role(allowed text[]) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.role = any (allowed)
  );
$$;

create function private.is_member(target_class uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.memberships m
    where m.class_id = target_class and m.user_id = (select auth.uid())
  );
$$;

-- An approved document, in a visible subject of one of my classes.
create function private.can_read_published(target_document uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.documents d
    join public.subjects s on s.id = d.subject_id
    where d.id = target_document
      and d.status = 'approved'
      and not s.hidden
      and private.is_member(s.class_id)
  );
$$;

-- Members see the names of people who shared a document they can read, nobody else's.
create function private.can_see_name(target_user uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.documents d
    where d.uploaded_by = target_user and private.can_read_published(d.id)
  );
$$;

revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function private.has_role(text[]) to authenticated;
grant execute on function private.is_member(uuid) to authenticated;
grant execute on function private.can_read_published(uuid) to authenticated;
grant execute on function private.can_see_name(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. What signed-in people can read. Nobody can write directly in Phase 1.
-- ---------------------------------------------------------------------------
grant select (id, level, name) on public.classes to authenticated;
grant select (id, display_name) on public.profiles to authenticated;
grant select on public.subjects to authenticated;
-- Not included: reviewed_by, review_reason and file_hash.
grant select (
  id, subject_id, type, number, title, academic_year, has_solution, sharing_basis, status,
  version, file_path, file_size, page_count, uploaded_by, submitted_at
) on public.documents to authenticated;

create policy "Members read their class" on public.classes
  for select to authenticated
  using (private.is_member(id));

create policy "People read their own name and contributors' names" on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or private.can_see_name(id));

create policy "Members read visible subjects, the admin reads all" on public.subjects
  for select to authenticated
  using (
    (not hidden and private.is_member(class_id))
    or (select private.has_role(array['admin']))
  );

create policy "Members read published documents" on public.documents
  for select to authenticated
  using (private.can_read_published(id));

create policy "Senders read their own documents" on public.documents
  for select to authenticated
  using (uploaded_by = (select auth.uid()));

create policy "Reviewers read every document" on public.documents
  for select to authenticated
  using ((select private.has_role(array['moderator', 'admin'])));

-- ---------------------------------------------------------------------------
-- 6. Actions that the website can call
-- ---------------------------------------------------------------------------
-- Who am I? Used by the website to choose which page to show.
create function public.my_account() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'display_name', p.display_name,
    'role', coalesce(p.role, 'student'),
    'is_member', exists (select 1 from public.memberships m where m.user_id = me.id)
  )
  from (select auth.uid() as id) me
  left join public.profiles p on p.id = me.id;
$$;

-- Returns: joined, wrong_code, too_many_attempts or invalid_name.
-- It returns a word instead of an error, because an error would cancel
-- everything, including the note that this attempt was wrong.
create function public.join_class(code text, display_name text) returns text
language plpgsql volatile security definer set search_path = ''
as $$
declare
  me uuid := auth.uid();
  clean_name text := btrim(regexp_replace(join_class.display_name, '\s+', ' ', 'g'));
  clean_code text := upper(btrim(join_class.code));
  found_class uuid;
begin
  if me is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;

  if exists (select 1 from public.memberships m where m.user_id = me) then
    return 'joined';
  end if;

  -- No "@", so that nobody publishes an email address by mistake.
  if clean_name is null or char_length(clean_name) not between 2 and 40
     or clean_name ~ '[@[:cntrl:]]' then
    return 'invalid_name';
  end if;

  -- One attempt at a time per person, so 100 simultaneous attempts cannot pass the limit.
  perform pg_advisory_xact_lock(hashtextextended(me::text, 0));

  delete from public.join_attempts a
  where a.user_id = me and a.attempted_at < now() - interval '1 day';

  if (
    select count(*) from public.join_attempts a
    where a.user_id = me and a.attempted_at > now() - interval '1 hour'
  ) >= 5 then
    return 'too_many_attempts';
  end if;

  select c.class_id into found_class
  from public.class_codes c
  where c.active and c.expires_at > now()
    and char_length(clean_code) <= 64
    and c.code_hash = extensions.crypt(clean_code, c.code_hash)
  limit 1;

  if found_class is null then
    insert into public.join_attempts (user_id) values (me);
    return 'wrong_code';
  end if;

  insert into public.profiles (id, display_name) values (me, clean_name)
  on conflict (id) do update set display_name = excluded.display_name;
  insert into public.memberships (class_id, user_id) values (found_class, me)
  on conflict do nothing;
  delete from public.join_attempts a where a.user_id = me;
  return 'joined';
end;
$$;

-- The admin publishes a file that was just uploaded. Returns the document's id.
create function public.admin_publish_document(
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

revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function public.my_account() to authenticated;
grant execute on function public.join_class(text, text) to authenticated;
grant execute on function public.admin_publish_document(
  uuid, text, smallint, text, text, boolean, text, text, text, integer
) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. Commands for the SQL Editor only. The website cannot call them.
-- ---------------------------------------------------------------------------
create function private.make_admin(email text, display_name text) returns text
language plpgsql volatile set search_path = ''
as $$
declare
  person uuid;
begin
  select u.id into person from auth.users u where lower(u.email) = lower(btrim(make_admin.email));
  if person is null then
    raise exception 'No account with this email. Sign in on the website first.';
  end if;

  insert into public.profiles (id, display_name, role)
  values (person, btrim(make_admin.display_name), 'admin')
  on conflict (id) do update set role = 'admin', display_name = excluded.display_name;
  insert into public.memberships (class_id, user_id)
  select c.id, person from public.classes c on conflict do nothing;
  return 'Admin ready';
end;
$$;

create function private.set_class_code(class_name text, code text, expires_on date) returns text
language plpgsql volatile set search_path = ''
as $$
declare
  target uuid;
  clean_code text := upper(btrim(set_class_code.code));
begin
  select c.id into target from public.classes c where c.name = set_class_code.class_name;
  if target is null then
    raise exception 'Unknown class';
  end if;
  if clean_code !~ '^[A-Z0-9-]{10,64}$' then
    raise exception 'Use 10 to 64 letters, digits or dashes';
  end if;
  if expires_on <= current_date then
    raise exception 'The date must be in the future';
  end if;

  update public.class_codes c set active = false where c.class_id = target and c.active;
  insert into public.class_codes (class_id, code_hash, expires_at)
  values (target, extensions.crypt(clean_code, extensions.gen_salt('bf', 10)), expires_on);
  return 'Class code ready';
end;
$$;

revoke execute on function private.make_admin(text, text) from public, anon, authenticated;
revoke execute on function private.set_class_code(text, text, date)
  from public, anon, authenticated;

commit;
