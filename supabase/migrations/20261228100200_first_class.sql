-- Phase 1, file 3 of 3: the first class and its Semester 1 subjects.
begin;

with new_class as (
  insert into public.classes (level, name) values ('L1', 'L1 LCS') returning id
)
insert into public.subjects (class_id, semester, name, slug, file_code, sort_order)
select new_class.id, 1, s.name, s.slug, s.file_code, s.sort_order
from new_class
cross join (
  values
    ('Technologies Web', 'technologies-web', 'Web', 1),
    ('Math pour l''info', 'math-info', 'Math', 2),
    ('ASD', 'asd', 'ASD', 3),
    ('Logique formelle', 'logique-formelle', 'Logique', 4),
    ('Architecture des ordinateurs', 'architecture', 'Architecture', 5),
    ('Systèmes d''exploitation', 'systemes-exploitation', 'Systemes', 6),
    ('Study Skills', 'study-skills', 'StudySkills', 7),
    ('Python', 'python', 'Python', 8)
) as s (name, slug, file_code, sort_order);

commit;
