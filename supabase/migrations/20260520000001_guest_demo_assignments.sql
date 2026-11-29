-- Podtask: three demo assignments for guest visitors.
--
-- Guests land in the Demo sandbox institution. Until now their dashboard
-- listed every self-practice upload in that institution's shared PERSONAL
-- course (60+ rows of other people's files). The app now hides PERSONAL
-- rows that are not the caller's own (lib/student/student-service-supabase.ts,
-- loadAssignmentsSb), and this migration gives guests something to look at
-- instead: three invented courses in the Demo sandbox, one published
-- assignment each, with every guest profile enrolled as a student.
--
-- These are ordinary published assignments, so the full flow works on them
-- (upload -> prepare-submission -> interview -> report). Settings stay '{}'
-- so guests get the usual guest integrity defaults (camera required).
--
-- Additive and idempotent: fixed ids, `on conflict do nothing`. To retire the
-- demo, archive the three assignments (status = 'archived').

-- 1) Courses (fixed ids so the trigger below can name them).
insert into public.courses (id, institution_id, name, code, semester, lecturer_name, status)
values
  ('00000000-0000-4000-a000-00000000de01', '00000000-0000-4000-a000-0000000d3170',
   'מבוא לפסיכולוגיה', 'DEMO-PSY101', '2027א', 'ד״ר מיכל אורן', 'active'),
  ('00000000-0000-4000-a000-00000000de02', '00000000-0000-4000-a000-0000000d3170',
   'יסודות הכלכלה', 'DEMO-ECO102', '2027א', 'פרופ׳ יואב שגיא', 'active'),
  ('00000000-0000-4000-a000-00000000de03', '00000000-0000-4000-a000-0000000d3170',
   'כתיבה אקדמית', 'DEMO-WRT100', '2027א', 'ד״ר רונית בר', 'active')
on conflict (id) do nothing;

-- 2) One published assignment per course.
insert into public.assignments (
  id, course_id, title, description, instructions, due_at, status, language,
  interview_duration_minutes, settings
)
values
  ('00000000-0000-4000-a000-00000000da01', '00000000-0000-4000-a000-00000000de01',
   'עבודה מסכמת: זיכרון ולמידה',
   'עבודה מסכמת על תהליכי זיכרון ולמידה, על בסיס המאמרים שנלמדו בקורס.',
   'כתבי עבודה של 4 עד 6 עמודים שמשווה בין שתי גישות להסבר תהליכי זיכרון. הציגי את הטענה המרכזית שלך, תמכי בה בממצאים מהמאמרים וסיימי בביקורת אישית.',
   '2027-01-17 21:59:00+00', 'published', 'he', 12, '{}'::jsonb),
  ('00000000-0000-4000-a000-00000000da02', '00000000-0000-4000-a000-00000000de02',
   'נייר עמדה: מדיניות דיור',
   'נייר עמדה קצר שמנתח צעד מדיניות אחד בשוק הדיור.',
   'בחרי צעד מדיניות אחד בשוק הדיור, הסבירי את ההיגיון הכלכלי שמאחוריו, נתחי את ההשפעה הצפויה על ההיצע והביקוש והמליצי אם להמשיך בו.',
   '2027-01-31 21:59:00+00', 'published', 'he', 12, '{}'::jsonb),
  ('00000000-0000-4000-a000-00000000da03', '00000000-0000-4000-a000-00000000de03',
   'סקירת ספרות: נושא לבחירתך',
   'סקירת ספרות קצרה בנושא שתבחרי, כהכנה לעבודה סמינריונית.',
   'אספי לפחות חמישה מקורות אקדמיים בנושא אחד, סכמי את הטענות המרכזיות, הצביעי על מחלוקות ועל פערים במחקר וסיימי בשאלת מחקר שהיית רוצה לבדוק.',
   '2027-02-14 21:59:00+00', 'published', 'he', 12, '{}'::jsonb)
on conflict (id) do nothing;

-- 3) Enroll guest profiles. Same e-mail patterns as isGuestIdentity
--    (lib/integrity/settings.ts): guest-…@guest.podtask.app from
--    create-guest-session, anon-…@guest.podtask.local from anonymous sign-in.
create or replace function private.is_guest_email(p_email text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(
    btrim(p_email) ~* '@guest\.podtask\.(app|local)$' or btrim(p_email) ~* '^anon-',
    false
  );
$$;

create or replace function private.ensure_guest_demo_membership()
returns trigger
language plpgsql
security definer
set search_path = public, private
as $$
begin
  if not private.is_guest_email(new.email) then
    return new;
  end if;

  insert into public.course_members (course_id, user_id, role)
  select c.id, new.id, 'student'
  from public.courses c
  where c.id in (
    '00000000-0000-4000-a000-00000000de01',
    '00000000-0000-4000-a000-00000000de02',
    '00000000-0000-4000-a000-00000000de03'
  )
  on conflict do nothing;

  return new;
end;
$$;

revoke all on function private.ensure_guest_demo_membership() from public, anon, authenticated;

drop trigger if exists ensure_guest_demo_membership_insert on public.profiles;
create trigger ensure_guest_demo_membership_insert
  after insert on public.profiles
  for each row execute function private.ensure_guest_demo_membership();

-- 4) Backfill existing guests.
insert into public.course_members (course_id, user_id, role)
select c.id, p.id, 'student'
from public.profiles p
cross join public.courses c
where private.is_guest_email(p.email)
  and c.id in (
    '00000000-0000-4000-a000-00000000de01',
    '00000000-0000-4000-a000-00000000de02',
    '00000000-0000-4000-a000-00000000de03'
  )
on conflict do nothing;
