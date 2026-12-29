-- Read only. Run it in the SQL Editor after the last migration file.
-- Every line must say "ok".
select 'Row Level Security on 12 tables' as check,
  case when count(*) = 12 and bool_and(c.relrowsecurity) then 'ok' else 'PROBLEM' end as result
from pg_class c
where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
  and c.relname in ('classes', 'profiles', 'memberships', 'class_codes', 'join_attempts',
    'subjects', 'documents', 'review_log', 'reports',
    'requests', 'request_votes', 'proposals')
union all
select 'Website cannot write to tables',
  case when count(*) = 0 then 'ok' else 'PROBLEM' end
from information_schema.role_table_grants
where table_schema = 'public' and grantee in ('anon', 'authenticated')
  and privilege_type <> 'SELECT'
union all
select 'Visitors have no access to tables',
  case when count(*) = 0 then 'ok' else 'PROBLEM' end
from information_schema.role_table_grants
where table_schema = 'public' and grantee = 'anon'
union all
select 'Private bucket, PDF only, 10 MB',
  case when count(*) = 1 then 'ok' else 'PROBLEM' end
from storage.buckets
where id = 'documents' and not public and file_size_limit = 10485760
  and allowed_mime_types = array['application/pdf']
union all
select '4 file rules',
  case when count(*) = 4 then 'ok' else 'PROBLEM' end
from pg_policies
where schemaname = 'storage' and tablename = 'objects' and policyname like 'documents: %'
union all
select 'Subjects exist',
  case when count(*) > 0 then 'ok' else 'PROBLEM' end
from public.subjects;
