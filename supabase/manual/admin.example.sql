-- Examples to copy into the SQL Editor of Supabase, then change THERE.
-- Do not write your real email or the real class code in this file: it is public.

-- 1. After your first sign-in on the website: become admin and member.
select private.make_admin('your-email@example.com', 'Your display name');

-- 2. Create the class code, or replace it. The old code stops working at once.
--    10 to 64 letters, digits or dashes. Choose something that cannot be guessed.
select private.set_class_code('L1 LCS', 'CHANGE-THIS-CODE', '2027-08-31');

-- 3. Let a member review documents. Write false to make them a student again.
select private.set_moderator('member-email@example.com', true);
