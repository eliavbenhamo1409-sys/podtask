-- Podtask: pedagogical assessment platform, data layer (docs/platform/ARCHITECTURE.md).
--
-- Additive. Existing rows keep today's behaviour: legacy course assignments,
-- legacy lecturers (admin-created, approved here), guests and students are
-- backfilled so podtask.org works unchanged. NOT applied to production from
-- podtask2 without the owner's explicit approval (the Supabase project is shared).
--
--   1. Access model: user_access is the source of truth for permissions
--      (role, lecturer approval, suspension). profiles.role becomes a mirror
--      written only by a trigger, so every existing RLS helper keeps working.
--      Super Admin is a separate grant (platform_admins) that always needs
--      MFA (aal2) and is never profiles.role = 'admin'.
--   2. Sign-up metadata is a request, never a grant: handle_new_user ignores
--      a client-supplied institution and creates a PENDING lecturer at most.
--   3. Lecturer <-> student links (many-to-many, history kept) and invitations
--      (hashed single-use tokens, expiry, revocation, optional e-mail binding).
--   4. Append-only audit log; versioned system settings.
--   5. Pedagogical rubrics: saved rubrics and an immutable rubric version per
--      published assignment.
--   6. Assignments get an owner and an audience (course | recipients |
--      all_linked); students reach new-style assignments only through an
--      ACTIVE link to the owner.
--   7. Assessment reviews: the lecturer approves or adjusts the proposed
--      grade; students of new-style assignments see results per the
--      assignment's policy (legacy assignments: unchanged).
--   8. SECURITY DEFINER RPCs for the lecturer workspace and the Super Admin
--      console. Sensitive content is never exposed to admins except through
--      an audited, reason-bound read.
--   9. Hardening of two legacy paths: lecturer_add_course_members only
--      enrols students linked to the caller (no enumeration oracle), and
--      lecturer_can_view_profile also covers linked students.

-- ===== 0. Types ==============================================================
do $$ begin
  create type public.platform_role as enum ('student', 'lecturer', 'guest');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.account_status as enum ('active', 'suspended', 'deletion_requested');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.lecturer_approval as enum ('none', 'pending', 'approved', 'rejected');
exception when duplicate_object then null; end $$;

-- ===== 1. Access model =======================================================
create table if not exists public.user_access (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role public.platform_role not null default 'student',
  status public.account_status not null default 'active',
  lecturer_approval public.lecturer_approval not null default 'none',
  approved_at timestamptz,
  approved_by uuid references auth.users(id) on delete set null,
  decision_note text,
  suspended_at timestamptz,
  suspended_by uuid references auth.users(id) on delete set null,
  suspension_reason text,
  deletion_requested_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint user_access_approval_only_for_lecturers
    check (role = 'lecturer' or lecturer_approval = 'none')
);
create index if not exists user_access_role_idx on public.user_access(role, lecturer_approval);
create index if not exists user_access_status_idx on public.user_access(status);
alter table public.user_access enable row level security;

drop policy if exists "user_access_self_select" on public.user_access;
create policy "user_access_self_select"
  on public.user_access for select to authenticated
  using (user_id = (select auth.uid()));

create table if not exists public.platform_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  granted_by uuid references auth.users(id) on delete set null,
  granted_at timestamptz not null default now(),
  note text
);
alter table public.platform_admins enable row level security;
drop policy if exists "platform_admin_self_select" on public.platform_admins;
create policy "platform_admin_self_select"
  on public.platform_admins for select to authenticated
  using (user_id = (select auth.uid()));

-- Helpers. SECURITY DEFINER so policies can call them without recursion.
create or replace function private.account_active(target_user_id uuid default auth.uid())
returns boolean language sql security definer stable set search_path = public, private as $$
  select coalesce((select ua.status = 'active' from public.user_access ua where ua.user_id = target_user_id), true);
$$;

create or replace function private.is_super_admin(target_user_id uuid default auth.uid())
returns boolean language sql security definer stable set search_path = public, private as $$
  select target_user_id is not null
     and exists (select 1 from public.platform_admins pa where pa.user_id = target_user_id)
     and private.account_active(target_user_id);
$$;

create or replace function private.mfa_verified()
returns boolean language sql stable set search_path = public, private as $$
  select coalesce(auth.jwt()->>'aal', 'aal1') = 'aal2';
$$;

create or replace function private.is_lecturer_account(target_user_id uuid default auth.uid())
returns boolean language sql security definer stable set search_path = public, private as $$
  select exists (
    select 1 from public.user_access ua
    where ua.user_id = target_user_id and ua.role = 'lecturer' and ua.status = 'active'
  );
$$;

create or replace function private.is_approved_lecturer(target_user_id uuid default auth.uid())
returns boolean language sql security definer stable set search_path = public, private as $$
  select exists (
    select 1 from public.user_access ua
    where ua.user_id = target_user_id and ua.role = 'lecturer'
      and ua.lecturer_approval = 'approved' and ua.status = 'active'
  );
$$;

create or replace function private.require_super_admin()
returns void language plpgsql security definer stable set search_path = public, private as $$
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if not private.is_super_admin(auth.uid()) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not private.mfa_verified() then
    raise exception 'mfa_required' using errcode = '42501';
  end if;
end;
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'private.account_active(uuid)', 'private.is_super_admin(uuid)', 'private.mfa_verified()',
    'private.is_lecturer_account(uuid)', 'private.is_approved_lecturer(uuid)', 'private.require_super_admin()'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;

-- profiles.role is a MIRROR of user_access: lecturer only while approved and
-- active; never 'admin'. The guard trigger lets only this sync change it.
create or replace function private.guard_profile_self_update()
returns trigger
language plpgsql
set search_path = public, private
as $$
begin
  if coalesce(current_setting('podtask.role_sync', true), '') = 'on' then
    return new;
  end if;
  if coalesce(auth.role(), '') in ('authenticated', 'anon')
     or current_user in ('authenticated', 'anon') then
    if new.role is distinct from old.role then
      raise exception 'profile_role_change_forbidden' using errcode = '42501';
    end if;
    if new.institution_id is distinct from old.institution_id then
      raise exception 'profile_institution_change_forbidden' using errcode = '42501';
    end if;
    if new.id is distinct from old.id
       or new.email is distinct from old.email
       or new.username is distinct from old.username then
      raise exception 'profile_identity_change_forbidden' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

create or replace function private.mirror_role(ua public.user_access)
returns public.app_role language sql immutable as $$
  select case
    when ua.role = 'lecturer' and ua.lecturer_approval = 'approved' and ua.status = 'active'
      then 'lecturer'::public.app_role
    else 'student'::public.app_role
  end;
$$;

create or replace function private.sync_profile_role()
returns trigger
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_mirror public.app_role := private.mirror_role(new);
begin
  perform set_config('podtask.role_sync', 'on', true);
  update public.profiles set role = v_mirror where id = new.user_id and role is distinct from v_mirror;
  perform set_config('podtask.role_sync', 'off', true);
  return null;
end;
$$;

drop trigger if exists sync_profile_role on public.user_access;
create trigger sync_profile_role
  after insert or update of role, status, lecturer_approval on public.user_access
  for each row execute function private.sync_profile_role();

-- A trusted SQL change of profiles.role (admin_create_account, the SQL
-- editor) is reflected back into user_access so the two never disagree.
create or replace function private.sync_access_from_profile()
returns trigger
language plpgsql
security definer
set search_path = public, private
as $$
begin
  if coalesce(current_setting('podtask.role_sync', true), '') = 'on' then
    return new;
  end if;
  if new.role in ('lecturer', 'admin') then
    insert into public.user_access (user_id, role, lecturer_approval, approved_at, decision_note)
    values (new.id, 'lecturer', 'approved', now(), 'set by trusted SQL')
    on conflict (user_id) do update
      set role = 'lecturer', lecturer_approval = 'approved',
          approved_at = coalesce(public.user_access.approved_at, now()), updated_at = now();
  elsif new.role = 'student' then
    update public.user_access
       set role = case when private.is_guest_email(new.email) then 'guest'::public.platform_role else 'student'::public.platform_role end,
           lecturer_approval = 'none', updated_at = now()
     where user_id = new.id and role = 'lecturer';
  end if;
  return new;
end;
$$;

drop trigger if exists sync_access_from_profile on public.profiles;
create trigger sync_access_from_profile
  after update of role on public.profiles
  for each row execute function private.sync_access_from_profile();

-- Sign-up: the profile as before, but the institution only from server-set
-- app metadata, and the access row from the e-mail kind / requested role.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_demo uuid := '00000000-0000-4000-a000-0000000d3170'::uuid;
  v_email text := coalesce(nullif(trim(new.email), ''), 'anon-' || new.id::text || '@guest.podtask.local');
  v_inst uuid;
  v_role public.platform_role;
  v_approval public.lecturer_approval := 'none';
begin
  begin
    v_inst := nullif(trim(new.raw_app_meta_data->>'institution_id'), '')::uuid;
  exception when others then
    v_inst := null;
  end;
  if v_inst is null or not exists (select 1 from public.institutions where id = v_inst) then
    v_inst := v_demo;
  end if;

  insert into public.profiles (id, email, full_name, role, locale, institution_id)
  values (
    new.id,
    v_email,
    left(coalesce(
      nullif(trim(new.raw_user_meta_data->>'full_name'), ''),
      case when new.email is null or trim(coalesce(new.email, '')) = '' then 'Guest visitor' else trim(new.email) end
    ), 120),
    'student',
    case when new.raw_user_meta_data->>'locale' in ('he', 'en') then new.raw_user_meta_data->>'locale' else 'he' end,
    v_inst
  )
  on conflict (id) do nothing;

  if private.is_guest_email(v_email) then
    v_role := 'guest';
  elsif new.raw_user_meta_data->>'requested_role' = 'lecturer'
        and coalesce((select value->>'mode' from public.system_settings where key = 'lecturer_registration'), 'approval_required') <> 'closed' then
    v_role := 'lecturer';
    v_approval := 'pending';
  else
    v_role := 'student';
  end if;

  insert into public.user_access (user_id, role, lecturer_approval)
  values (new.id, v_role, v_approval)
  on conflict (user_id) do nothing;
  return new;
end;
$$;

-- Backfill: every existing profile gets an access row matching today.
insert into public.user_access (user_id, role, lecturer_approval, approved_at, decision_note)
select
  p.id,
  case
    when p.role in ('lecturer', 'admin') then 'lecturer'::public.platform_role
    when private.is_guest_email(p.email) then 'guest'::public.platform_role
    else 'student'::public.platform_role
  end,
  case when p.role in ('lecturer', 'admin') then 'approved'::public.lecturer_approval else 'none'::public.lecturer_approval end,
  case when p.role in ('lecturer', 'admin') then now() else null end,
  case when p.role in ('lecturer', 'admin') then 'legacy account (admin-created)' else null end
from public.profiles p
where exists (select 1 from auth.users u where u.id = p.id)
on conflict (user_id) do nothing;

-- ===== 2. Audit log ==========================================================
create table if not exists public.audit_log (
  id bigint generated always as identity primary key,
  occurred_at timestamptz not null default now(),
  actor_id uuid,
  actor_kind text,
  action text not null,
  target_type text,
  target_id uuid,
  details jsonb not null default '{}'::jsonb
);
create index if not exists audit_log_occurred_idx on public.audit_log(occurred_at desc);
create index if not exists audit_log_target_idx on public.audit_log(target_type, target_id);
create index if not exists audit_log_actor_idx on public.audit_log(actor_id, occurred_at desc);
create index if not exists audit_log_action_idx on public.audit_log(action, occurred_at desc);
alter table public.audit_log enable row level security;
revoke all on table public.audit_log from anon, authenticated;

create or replace function private.audit_log_append_only()
returns trigger language plpgsql as $$
begin
  raise exception 'audit_log_is_append_only' using errcode = '42501';
end;
$$;
drop trigger if exists audit_log_no_update on public.audit_log;
create trigger audit_log_no_update
  before update or delete on public.audit_log
  for each row execute function private.audit_log_append_only();
drop trigger if exists audit_log_no_truncate on public.audit_log;
create trigger audit_log_no_truncate
  before truncate on public.audit_log
  for each statement execute function private.audit_log_append_only();

create or replace function private.audit(
  p_action text,
  p_target_type text default null,
  p_target_id uuid default null,
  p_details jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_actor uuid := auth.uid();
  v_kind text;
begin
  v_kind := case
    when v_actor is null then 'system'
    when private.is_super_admin(v_actor) then 'super_admin'
    else coalesce((select ua.role::text from public.user_access ua where ua.user_id = v_actor), 'user')
  end;
  insert into public.audit_log (actor_id, actor_kind, action, target_type, target_id, details)
  values (v_actor, v_kind, p_action, p_target_type, p_target_id, coalesce(p_details, '{}'::jsonb));
end;
$$;
revoke all on function private.audit(text, text, uuid, jsonb) from public, anon, authenticated;
grant execute on function private.audit(text, text, uuid, jsonb) to service_role;

-- ===== 3. System settings ====================================================
create table if not exists public.system_settings (
  key text primary key check (key ~ '^[a-z][a-z0-9_]{1,63}$'),
  value jsonb not null,
  version integer not null default 1,
  is_public boolean not null default false,
  updated_by uuid,
  updated_at timestamptz not null default now()
);
alter table public.system_settings enable row level security;

create table if not exists public.system_settings_history (
  id bigint generated always as identity primary key,
  key text not null,
  value jsonb not null,
  version integer not null,
  changed_by uuid,
  changed_at timestamptz not null default now()
);
alter table public.system_settings_history enable row level security;
drop trigger if exists system_settings_history_append_only on public.system_settings_history;
create trigger system_settings_history_append_only
  before update or delete on public.system_settings_history
  for each row execute function private.audit_log_append_only();

-- Six integer weights 0..100 that sum to exactly 100 (mirrors pedagogy/weights.ts).
create or replace function private.valid_weights(p jsonb)
returns boolean language plpgsql immutable as $$
declare
  k text;
  v jsonb;
  total int := 0;
begin
  if p is null or jsonb_typeof(p) <> 'object' then return false; end if;
  foreach k in array array['knowledge', 'understanding', 'process', 'critical_thinking', 'reflection', 'presentation'] loop
    v := p->k;
    if v is null or jsonb_typeof(v) <> 'number' then return false; end if;
    if (v::text)::numeric <> trunc((v::text)::numeric) then return false; end if;
    if (v::text)::int < 0 or (v::text)::int > 100 then return false; end if;
    total := total + (v::text)::int;
  end loop;
  return total = 100;
end;
$$;

insert into public.system_settings (key, value, is_public) values
  ('pedagogy_presets', '{
     "knowledge_understanding": {"weights": {"knowledge": 30, "understanding": 40, "process": 10, "critical_thinking": 10, "reflection": 5, "presentation": 5}},
     "learning_process": {"weights": {"knowledge": 15, "understanding": 20, "process": 40, "critical_thinking": 5, "reflection": 20, "presentation": 0}},
     "higher_order": {"weights": {"knowledge": 10, "understanding": 25, "process": 10, "critical_thinking": 40, "reflection": 15, "presentation": 0}}
   }'::jsonb, true),
  ('interview_engine', '{"default_question_count": 5, "max_question_count": 5, "default_duration_minutes": 12, "max_duration_minutes": 30}'::jsonb, true),
  ('guest_limits', '{"max_file_mb": 10, "max_interviews_per_day": 3, "retention_days": 30}'::jsonb, true),
  ('lecturer_registration', '{"mode": "approval_required"}'::jsonb, true),
  ('results_policy', '{"default_visibility": "after_approval"}'::jsonb, true),
  ('data_retention', '{"guest_days": 30, "documents_days": null, "transcripts_days": null}'::jsonb, false),
  ('budget', '{"monthly_usd_cap": null, "alert_at_percent": 80}'::jsonb, false),
  ('feature_flags', '{"grounded_planner": true, "pedagogy_grading": true}'::jsonb, false)
on conflict (key) do nothing;

create or replace function public.get_public_settings()
returns jsonb language sql security definer stable set search_path = public, private as $$
  select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) from public.system_settings where is_public;
$$;
revoke all on function public.get_public_settings() from public;
grant execute on function public.get_public_settings() to anon, authenticated, service_role;

create or replace function private.setting(p_key text)
returns jsonb language sql security definer stable set search_path = public, private as $$
  select value from public.system_settings where key = p_key;
$$;
revoke all on function private.setting(text) from public, anon, authenticated;

-- ===== 4. Lecturer <-> student links =========================================
create table if not exists public.lecturer_students (
  id uuid primary key default gen_random_uuid(),
  lecturer_id uuid not null references public.profiles(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'active' check (status in ('active', 'ended')),
  source text not null check (source in ('admin', 'invitation', 'legacy')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  ended_at timestamptz,
  ended_by uuid references auth.users(id) on delete set null,
  end_reason text,
  constraint lecturer_students_distinct check (lecturer_id <> student_id),
  constraint lecturer_students_end_consistent check ((status = 'ended') = (ended_at is not null))
);
create unique index if not exists lecturer_students_active_uidx
  on public.lecturer_students(lecturer_id, student_id) where status = 'active';
create index if not exists lecturer_students_student_idx
  on public.lecturer_students(student_id) where status = 'active';
alter table public.lecturer_students enable row level security;
drop policy if exists "lecturer_student_party_select" on public.lecturer_students;
create policy "lecturer_student_party_select"
  on public.lecturer_students for select to authenticated
  using (lecturer_id = (select auth.uid()) or student_id = (select auth.uid()));

create or replace function private.has_active_link(p_lecturer uuid, p_student uuid)
returns boolean language sql security definer stable set search_path = public, private as $$
  select exists (
    select 1 from public.lecturer_students l
    where l.lecturer_id = p_lecturer and l.student_id = p_student and l.status = 'active'
  );
$$;
revoke all on function private.has_active_link(uuid, uuid) from public, anon;
grant execute on function private.has_active_link(uuid, uuid) to authenticated, service_role;

-- Legacy rosters become links, so existing lecturers keep their students.
insert into public.lecturer_students (lecturer_id, student_id, source)
select distinct lm.user_id, sm.user_id, 'legacy'
from public.course_members lm
join public.course_members sm on sm.course_id = lm.course_id and sm.role = 'student'
join public.courses c on c.id = lm.course_id
join public.profiles lp on lp.id = lm.user_id and lp.role in ('lecturer', 'admin')
join public.profiles sp on sp.id = sm.user_id and sp.role = 'student'
where lm.role in ('lecturer', 'ta')
  and c.code <> 'PERSONAL' and c.code not like 'DEMO-%' and c.code not like 'WS-%'
  and lm.user_id <> sm.user_id
on conflict (lecturer_id, student_id) where status = 'active' do nothing;

-- ===== 5. Invitations ========================================================
create table if not exists public.lecturer_invitations (
  id uuid primary key default gen_random_uuid(),
  lecturer_id uuid not null references public.profiles(id) on delete cascade,
  token_hash text not null unique,
  email text,
  note text,
  max_uses integer not null default 1 check (max_uses between 1 and 200),
  use_count integer not null default 0 check (use_count >= 0),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists lecturer_invitations_lecturer_idx on public.lecturer_invitations(lecturer_id, created_at desc);
alter table public.lecturer_invitations enable row level security;
drop policy if exists "lecturer_invitation_owner_select" on public.lecturer_invitations;
create policy "lecturer_invitation_owner_select"
  on public.lecturer_invitations for select to authenticated
  using (lecturer_id = (select auth.uid()));

create table if not exists public.lecturer_invitation_uses (
  invitation_id uuid not null references public.lecturer_invitations(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  used_at timestamptz not null default now(),
  primary key (invitation_id, student_id)
);
alter table public.lecturer_invitation_uses enable row level security;

-- ===== 6. Rubrics ============================================================
create table if not exists public.saved_rubrics (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  preset_key text check (preset_key in ('knowledge_understanding', 'learning_process', 'higher_order')),
  weights jsonb not null check (private.valid_weights(weights)),
  details jsonb not null default '{}'::jsonb,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists saved_rubrics_owner_idx on public.saved_rubrics(owner_id) where not archived;
alter table public.saved_rubrics enable row level security;
drop policy if exists "saved_rubric_owner_select" on public.saved_rubrics;
create policy "saved_rubric_owner_select" on public.saved_rubrics for select to authenticated
  using (owner_id = (select auth.uid()));
drop policy if exists "saved_rubric_owner_insert" on public.saved_rubrics;
create policy "saved_rubric_owner_insert" on public.saved_rubrics for insert to authenticated
  with check (owner_id = (select auth.uid()) and private.is_lecturer_account());
drop policy if exists "saved_rubric_owner_update" on public.saved_rubrics;
create policy "saved_rubric_owner_update" on public.saved_rubrics for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()) and private.is_lecturer_account());
drop policy if exists "saved_rubric_owner_delete" on public.saved_rubrics;
create policy "saved_rubric_owner_delete" on public.saved_rubrics for delete to authenticated
  using (owner_id = (select auth.uid()));

-- ===== 7. Assignments: owner, audience, recipients, rubric versions =========
alter table public.assignments add column if not exists owner_id uuid references public.profiles(id) on delete set null;
alter table public.assignments add column if not exists audience text not null default 'course';
alter table public.assignments drop constraint if exists assignments_audience_check;
alter table public.assignments add constraint assignments_audience_check check (audience in ('course', 'recipients', 'all_linked'));
alter table public.assignments add column if not exists published_at timestamptz;
alter table public.assignments add column if not exists rubric_version integer;
create index if not exists assignments_owner_idx on public.assignments(owner_id) where owner_id is not null;

create table if not exists public.assignment_recipients (
  assignment_id uuid not null references public.assignments(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  added_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (assignment_id, student_id)
);
create index if not exists assignment_recipients_student_idx on public.assignment_recipients(student_id);
alter table public.assignment_recipients enable row level security;

create table if not exists public.assignment_rubric_versions (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references public.assignments(id) on delete cascade,
  version integer not null check (version >= 1),
  preset_key text,
  customized boolean not null default false,
  weights jsonb not null check (private.valid_weights(weights)),
  snapshot jsonb not null check (snapshot->>'schema' = 'pedagogy-rubric/v1'),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (assignment_id, version)
);
alter table public.assignment_rubric_versions enable row level security;
create or replace function private.rubric_version_immutable()
returns trigger language plpgsql as $$
begin
  raise exception 'rubric_version_is_immutable' using errcode = '42501';
end;
$$;
drop trigger if exists rubric_version_no_update on public.assignment_rubric_versions;
create trigger rubric_version_no_update
  before update on public.assignment_rubric_versions
  for each row execute function private.rubric_version_immutable();

-- Can this student reach this new-style assignment? Published, owner still
-- linked to the student (ACTIVE link), and addressed to them.
create or replace function private.student_can_access_assignment(p_assignment uuid, p_uid uuid default auth.uid())
returns boolean language sql security definer stable set search_path = public, private as $$
  select exists (
    select 1 from public.assignments a
    where a.id = p_assignment
      and a.status = 'published'
      and a.owner_id is not null
      and a.audience in ('recipients', 'all_linked')
      and private.account_active(p_uid)
      and private.has_active_link(a.owner_id, p_uid)
      and (
        a.audience = 'all_linked'
        or exists (select 1 from public.assignment_recipients r where r.assignment_id = a.id and r.student_id = p_uid)
      )
  );
$$;

-- A student keeps seeing an assignment they already submitted to (history),
-- even after the link ended; new work needs an active link.
create or replace function private.student_sees_assignment(p_assignment uuid, p_uid uuid default auth.uid())
returns boolean language sql security definer stable set search_path = public, private as $$
  select private.student_can_access_assignment(p_assignment, p_uid)
      or exists (select 1 from public.submissions s where s.assignment_id = p_assignment and s.student_id = p_uid);
$$;

create or replace function private.is_assignment_owner(p_assignment uuid, p_uid uuid default auth.uid())
returns boolean language sql security definer stable set search_path = public, private as $$
  select exists (select 1 from public.assignments a where a.id = p_assignment and a.owner_id = p_uid and p_uid is not null);
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'private.student_can_access_assignment(uuid, uuid)', 'private.student_sees_assignment(uuid, uuid)',
    'private.is_assignment_owner(uuid, uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;

drop policy if exists "assignment_owner_select" on public.assignments;
create policy "assignment_owner_select" on public.assignments for select to authenticated
  using (owner_id = (select auth.uid()));
drop policy if exists "assignment_linked_student_select" on public.assignments;
create policy "assignment_linked_student_select" on public.assignments for select to authenticated
  using (owner_id is not null and private.student_sees_assignment(id));

drop policy if exists "assignment_recipient_lecturer_select" on public.assignment_recipients;
create policy "assignment_recipient_lecturer_select" on public.assignment_recipients for select to authenticated
  using (private.is_assignment_owner(assignment_id) or private.is_assignment_lecturer(assignment_id));
drop policy if exists "assignment_recipient_self_select" on public.assignment_recipients;
create policy "assignment_recipient_self_select" on public.assignment_recipients for select to authenticated
  using (student_id = (select auth.uid()));

drop policy if exists "rubric_version_lecturer_select" on public.assignment_rubric_versions;
create policy "rubric_version_lecturer_select" on public.assignment_rubric_versions for select to authenticated
  using (private.is_assignment_owner(assignment_id) or private.is_assignment_lecturer(assignment_id));
drop policy if exists "rubric_version_student_select" on public.assignment_rubric_versions;
create policy "rubric_version_student_select" on public.assignment_rubric_versions for select to authenticated
  using (private.student_sees_assignment(assignment_id));

-- Submissions: legacy course assignments as before; new-style ones need an
-- active link; a suspended account submits nothing.
drop policy if exists "submission_student_insert" on public.submissions;
create policy "submission_student_insert"
  on public.submissions for insert to authenticated
  with check (
    student_id = auth.uid()
    and status = 'uploaded'
    and private.account_active()
    and exists (
      select 1 from public.assignments a
      where a.id = submissions.assignment_id
        and a.status = 'published'
        and (
          (a.audience = 'course' and private.is_course_member(a.course_id))
          or private.student_can_access_assignment(a.id)
        )
    )
  );

-- Data-layer guards for new-style assignments: ownership, audience and the
-- rubric pointer change only through the RPCs below; a published assignment
-- always has a valid rubric version and an approved, active owner.
create or replace function private.guard_assignment_write()
returns trigger
language plpgsql
set search_path = public, private
as $$
declare
  v_trusted boolean := coalesce(current_setting('podtask.trusted_write', true), '') = 'on';
  v_client boolean := coalesce(auth.role(), '') in ('authenticated', 'anon') or current_user in ('authenticated', 'anon');
  v_was_published boolean := false;
begin
  if tg_op = 'UPDATE' then
    v_was_published := old.status = 'published';
  end if;
  if v_client and not v_trusted then
    if tg_op = 'INSERT' then
      if new.owner_id is not null or new.audience <> 'course' or new.rubric_version is not null then
        raise exception 'assignment_fields_rpc_only' using errcode = '42501';
      end if;
    else
      if new.owner_id is distinct from old.owner_id
         or new.audience is distinct from old.audience
         or new.rubric_version is distinct from old.rubric_version
         or new.published_at is distinct from old.published_at then
        raise exception 'assignment_fields_rpc_only' using errcode = '42501';
      end if;
      if old.owner_id is not null and new.status = 'published' and not v_was_published then
        raise exception 'publish_through_rpc' using errcode = '42501';
      end if;
    end if;
  end if;
  if new.owner_id is not null and new.status = 'published' then
    if new.rubric_version is null or not exists (
      select 1 from public.assignment_rubric_versions v
      where v.assignment_id = new.id and v.version = new.rubric_version
    ) then
      raise exception 'publish_requires_valid_rubric' using errcode = '23514';
    end if;
    if not v_was_published and not private.is_approved_lecturer(new.owner_id) then
      raise exception 'publish_requires_approved_lecturer' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists guard_assignment_write on public.assignments;
create trigger guard_assignment_write
  before insert or update on public.assignments
  for each row execute function private.guard_assignment_write();

-- ===== 8. Lecturer visibility of linked students ============================
create or replace function private.lecturer_can_view_profile(
  target_profile_id uuid,
  target_user_id uuid default auth.uid()
)
returns boolean
language sql
security definer
stable
set search_path = public, private
as $$
  select private.is_staff(target_user_id) and (
    exists (
      select 1
      from public.course_members student
      join public.course_members me on me.course_id = student.course_id
      where student.user_id = target_profile_id
        and me.user_id = target_user_id
        and me.role in ('lecturer', 'ta')
    )
    or private.has_active_link(target_user_id, target_profile_id)
    or exists (
      select 1 from public.submissions s
      join public.assignments a on a.id = s.assignment_id
      where s.student_id = target_profile_id and a.owner_id = target_user_id
    )
  );
$$;

-- Legacy enrolment: only students linked to the caller. Unknown and
-- unlinked identifiers come back in the same bucket, so the RPC can no
-- longer tell a lecturer which e-mails or usernames have accounts.
create or replace function public.lecturer_add_course_members(
  p_course_id uuid,
  p_emails text[]
)
returns jsonb
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_norm text;
  v_profile_id uuid;
  v_added text[] := '{}';
  v_missing text[] := '{}';
  v_already text[] := '{}';
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if not private.is_course_lecturer(p_course_id, v_uid) or not private.account_active(v_uid) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_emails is null or array_length(p_emails, 1) is null then
    return jsonb_build_object('added', '[]'::jsonb, 'missing', '[]'::jsonb, 'already', '[]'::jsonb);
  end if;
  if array_length(p_emails, 1) > 200 then
    raise exception 'too_many_emails';
  end if;

  foreach v_email in array p_emails loop
    v_norm := lower(btrim(coalesce(v_email, '')));
    continue when v_norm = '';
    v_profile_id := null;
    select p.id into v_profile_id
    from public.profiles p
    where (case when position('@' in v_norm) > 0 then lower(p.email) = v_norm else p.username = v_norm end)
      and p.role = 'student'
      and private.has_active_link(v_uid, p.id)
    limit 1;
    if v_profile_id is null then
      v_missing := array_append(v_missing, v_norm);
      continue;
    end if;
    if exists (
      select 1 from public.course_members cm
      where cm.course_id = p_course_id and cm.user_id = v_profile_id and cm.role = 'student'
    ) then
      v_already := array_append(v_already, v_norm);
      continue;
    end if;
    insert into public.course_members (course_id, user_id, role)
    values (p_course_id, v_profile_id, 'student')
    on conflict do nothing;
    v_added := array_append(v_added, v_norm);
  end loop;

  return jsonb_build_object('added', to_jsonb(v_added), 'missing', to_jsonb(v_missing), 'already', to_jsonb(v_already));
end;
$$;
revoke all on function public.lecturer_add_course_members(uuid, text[]) from public, anon;
grant execute on function public.lecturer_add_course_members(uuid, text[]) to authenticated;

-- ===== 9. Assessment reviews (lecturer approval of the proposed grade) ======
create table if not exists public.assessment_reviews (
  interview_id uuid primary key references public.interviews(id) on delete cascade,
  assignment_id uuid not null references public.assignments(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  reviewer_id uuid references public.profiles(id) on delete set null,
  decision text not null check (decision in ('approved', 'adjusted', 'returned')),
  proposed_score numeric(5, 1) check (proposed_score is null or proposed_score between 0 and 100),
  final_score numeric(5, 1) check (final_score is null or final_score between 0 and 100),
  criteria jsonb not null default '{}'::jsonb,
  reason text,
  rubric_version integer,
  engine_version text,
  grading_run_id uuid,
  decided_at timestamptz not null default now()
);
create index if not exists assessment_reviews_assignment_idx on public.assessment_reviews(assignment_id);
alter table public.assessment_reviews enable row level security;

create table if not exists public.assessment_review_history (
  id bigint generated always as identity primary key,
  interview_id uuid not null references public.interviews(id) on delete cascade,
  reviewer_id uuid,
  decision text not null,
  proposed_score numeric(5, 1),
  final_score numeric(5, 1),
  criteria jsonb not null default '{}'::jsonb,
  reason text,
  decided_at timestamptz not null default now()
);
alter table public.assessment_review_history enable row level security;
drop trigger if exists assessment_review_history_append_only on public.assessment_review_history;
create trigger assessment_review_history_append_only
  before update or delete on public.assessment_review_history
  for each row execute function private.audit_log_append_only();

-- Results visibility for the student. Legacy assignments (no owner or no
-- policy): unchanged, the student sees the report as soon as it exists.
create or replace function private.student_can_see_result(p_interview uuid, p_uid uuid default auth.uid())
returns boolean language sql security definer stable set search_path = public, private as $$
  select coalesce((
    select case
      when a.owner_id is null or coalesce(a.settings->'pedagogy'->>'results_visibility', '') = '' then true
      when a.settings->'pedagogy'->>'results_visibility' = 'immediate' then true
      when a.settings->'pedagogy'->>'results_visibility' = 'hidden' then false
      else exists (
        select 1 from public.assessment_reviews r
        where r.interview_id = i.id and r.decision in ('approved', 'adjusted')
      )
    end
    from public.interviews i
    join public.assignments a on a.id = i.assignment_id
    where i.id = p_interview and i.student_id = p_uid
  ), false);
$$;
revoke all on function private.student_can_see_result(uuid, uuid) from public, anon;
grant execute on function private.student_can_see_result(uuid, uuid) to authenticated, service_role;

drop policy if exists "report_owner_select" on public.reports;
create policy "report_owner_select" on public.reports for select to authenticated
  using (student_id = (select auth.uid()) and private.student_can_see_result(interview_id));

drop policy if exists "assessment_review_lecturer_select" on public.assessment_reviews;
create policy "assessment_review_lecturer_select" on public.assessment_reviews for select to authenticated
  using (private.is_interview_lecturer(interview_id));
drop policy if exists "assessment_review_student_select" on public.assessment_reviews;
create policy "assessment_review_student_select" on public.assessment_reviews for select to authenticated
  using (
    student_id = (select auth.uid())
    and decision in ('approved', 'adjusted')
    and private.student_can_see_result(interview_id)
  );
drop policy if exists "assessment_review_history_lecturer_select" on public.assessment_review_history;
create policy "assessment_review_history_lecturer_select" on public.assessment_review_history for select to authenticated
  using (private.is_interview_lecturer(interview_id));

-- ===== 10. Lecturer workspace RPCs ===========================================
-- Every new-style assignment lives in its owner's workspace course, so the
-- existing lecturer read paths (course membership) cover it unchanged.
create or replace function private.lecturer_workspace_course(p_uid uuid)
returns uuid
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_code text := 'WS-' || replace(p_uid::text, '-', '');
  v_course uuid;
  v_inst uuid;
  v_name text;
begin
  select id into v_course from public.courses where code = v_code limit 1;
  if v_course is null then
    select coalesce(p.institution_id, '00000000-0000-4000-a000-0000000d3170'::uuid), coalesce(p.full_name, p.email)
      into v_inst, v_name
    from public.profiles p where p.id = p_uid;
    insert into public.courses (institution_id, name, code, semester, lecturer_name, status)
    values (coalesce(v_inst, '00000000-0000-4000-a000-0000000d3170'::uuid), left('מטלות · ' || coalesce(v_name, 'Podtask'), 120), v_code, 'ongoing', v_name, 'active')
    returning id into v_course;
  end if;
  insert into public.course_members (course_id, user_id, role)
  values (v_course, p_uid, 'lecturer')
  on conflict do nothing;
  return v_course;
end;
$$;
revoke all on function private.lecturer_workspace_course(uuid) from public, anon, authenticated;

create or replace function private.jtext(p jsonb, k text, max_len int)
returns text language sql immutable as $$
  select nullif(left(btrim(coalesce(p->>k, '')), max_len), '');
$$;

create or replace function private.jtext_array(p jsonb, max_items int, max_len int)
returns jsonb language sql immutable as $$
  select coalesce(jsonb_agg(to_jsonb(left(btrim(x), max_len))), '[]'::jsonb)
  from (
    select x from jsonb_array_elements_text(case when jsonb_typeof(p) = 'array' then p else '[]'::jsonb end) with ordinality as t(x, n)
    where btrim(x) <> '' order by n limit max_items
  ) s;
$$;

create or replace function public.lecturer_my_status()
returns jsonb language sql security definer stable set search_path = public, private as $$
  select jsonb_build_object(
    'user_id', auth.uid(),
    'role', ua.role,
    'status', ua.status,
    'lecturer_approval', ua.lecturer_approval,
    'decision_note', ua.decision_note,
    'is_super_admin', private.is_super_admin(auth.uid()),
    'mfa_verified', private.mfa_verified()
  )
  from public.user_access ua where ua.user_id = auth.uid();
$$;
revoke all on function public.lecturer_my_status() from public, anon;
grant execute on function public.lecturer_my_status() to authenticated;

-- Create or update a new-style assignment (spec §9). Drafts may be saved
-- with unfinished weights; publishing requires an approved lecturer, weights
-- summing to 100 and linked recipients. A rubric change on a published
-- assignment creates a new immutable version; earlier interviews keep the
-- version they were planned and graded with.
create or replace function public.lecturer_save_assignment(p_assignment_id uuid, p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_uid uuid := auth.uid();
  v_a public.assignments%rowtype;
  v_is_new boolean := p_assignment_id is null;
  v_publish boolean := coalesce((p_payload->>'publish')::boolean, false);
  v_title text := private.jtext(p_payload, 'title', 200);
  v_lang text := coalesce(private.jtext(p_payload, 'language', 2), 'he');
  v_weights jsonb := p_payload->'weights';
  v_preset text := private.jtext(p_payload, 'preset_key', 40);
  v_audience text := coalesce(private.jtext(p_payload, 'audience', 20), 'recipients');
  v_engine jsonb := coalesce(private.setting('interview_engine'), '{}'::jsonb);
  v_qcount int := coalesce((p_payload->>'question_count')::int, (v_engine->>'default_question_count')::int, 5);
  v_duration int := coalesce((p_payload->>'duration_minutes')::int, (v_engine->>'default_duration_minutes')::int, 12);
  v_visibility text := coalesce(private.jtext(p_payload, 'results_visibility', 20), (private.setting('results_policy')->>'default_visibility'), 'after_approval');
  v_recipients uuid[] := '{}';
  v_bad uuid[];
  v_course uuid;
  v_settings jsonb;
  v_version int;
  v_last public.assignment_rubric_versions%rowtype;
  v_due timestamptz;
  v_warnings text[] := '{}';
  v_status public.assignment_status;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if not private.is_lecturer_account(v_uid) then raise exception 'forbidden' using errcode = '42501'; end if;
  if v_title is null then raise exception 'invalid_title' using errcode = '22023'; end if;
  if v_lang not in ('he', 'en') then raise exception 'invalid_language' using errcode = '22023'; end if;
  if v_audience not in ('recipients', 'all_linked') then raise exception 'invalid_audience' using errcode = '22023'; end if;
  if v_visibility not in ('after_approval', 'immediate', 'hidden') then raise exception 'invalid_results_visibility' using errcode = '22023'; end if;
  if v_preset is not null and v_preset not in ('knowledge_understanding', 'learning_process', 'higher_order') then
    raise exception 'invalid_preset' using errcode = '22023';
  end if;
  if v_qcount < 3 or v_qcount > coalesce((v_engine->>'max_question_count')::int, 5) then
    raise exception 'invalid_question_count' using errcode = '22023';
  end if;
  if v_duration < 5 or v_duration > coalesce((v_engine->>'max_duration_minutes')::int, 30) then
    raise exception 'invalid_duration' using errcode = '22023';
  end if;
  begin
    v_due := nullif(p_payload->>'due_at', '')::timestamptz;
  exception when others then
    raise exception 'invalid_due_at' using errcode = '22023';
  end;
  if jsonb_typeof(p_payload->'recipient_ids') = 'array' then
    select coalesce(array_agg(distinct x::uuid), '{}') into v_recipients
    from jsonb_array_elements_text(p_payload->'recipient_ids') x;
  end if;
  if array_length(v_recipients, 1) > 500 then raise exception 'too_many_recipients' using errcode = '22023'; end if;

  if not v_is_new then
    select * into v_a from public.assignments where id = p_assignment_id for update;
    if not found or v_a.owner_id is distinct from v_uid then
      raise exception 'forbidden' using errcode = '42501';
    end if;
  end if;

  if v_publish then
    if not private.is_approved_lecturer(v_uid) then
      raise exception 'lecturer_not_approved' using errcode = '42501';
    end if;
    if not private.valid_weights(v_weights) then
      raise exception 'weights_must_sum_to_100' using errcode = '22023';
    end if;
    if v_audience = 'recipients' and coalesce(array_length(v_recipients, 1), 0) = 0 then
      raise exception 'recipients_required' using errcode = '22023';
    end if;
  end if;
  if coalesce(array_length(v_recipients, 1), 0) > 0 then
    select array_agg(r) into v_bad from unnest(v_recipients) r where not private.has_active_link(v_uid, r);
    if v_bad is not null then raise exception 'recipient_not_linked' using errcode = '42501'; end if;
  end if;
  if v_audience = 'all_linked' and not exists (select 1 from public.lecturer_students where lecturer_id = v_uid and status = 'active') then
    v_warnings := array_append(v_warnings, 'no_linked_students');
  end if;

  v_settings := coalesce(case when v_is_new then null else v_a.settings end, '{}'::jsonb)
    || jsonb_build_object(
      'integrity', coalesce(p_payload->'integrity', case when v_is_new then '{}'::jsonb else coalesce(v_a.settings->'integrity', '{}'::jsonb) end),
      'interview', jsonb_build_object(
        'question_count', v_qcount,
        'complexity', coalesce(nullif(p_payload->>'complexity', ''), 'standard'),
        'allow_document_reference', coalesce((p_payload->>'allow_document_reference')::boolean, false),
        'external_knowledge', jsonb_build_object(
          'allowed', coalesce((p_payload->'external_knowledge'->>'allowed')::boolean, false),
          'scope', private.jtext(p_payload->'external_knowledge', 'scope', 600)
        ),
        'approved_materials', private.jtext(p_payload, 'approved_materials', 2000),
        'mandatory_questions', private.jtext_array(p_payload->'mandatory_questions', 5, 400),
        'excluded_topics', private.jtext_array(p_payload->'excluded_topics', 10, 120),
        'accessibility', jsonb_build_object(
          'extra_time', coalesce((p_payload->'accessibility'->>'extra_time')::boolean, false),
          'notes', private.jtext(p_payload->'accessibility', 'notes', 600)
        )
      ),
      'pedagogy', jsonb_build_object(
        'preset_key', v_preset,
        'draft_weights', case when v_weights is not null and jsonb_typeof(v_weights) = 'object' then v_weights else null end,
        'details', coalesce(p_payload->'details', '{}'::jsonb),
        'results_visibility', v_visibility,
        'subject', private.jtext(p_payload, 'subject', 120),
        'level', private.jtext(p_payload, 'level', 120),
        'product_type', private.jtext(p_payload, 'product_type', 60)
      )
    );
  if (v_settings->'interview'->>'complexity') not in ('basic', 'standard', 'advanced') then
    raise exception 'invalid_complexity' using errcode = '22023';
  end if;

  perform set_config('podtask.trusted_write', 'on', true);
  if v_is_new then
    v_course := private.lecturer_workspace_course(v_uid);
    insert into public.assignments (
      course_id, title, description, instructions, due_at, status, language,
      interview_duration_minutes, settings, owner_id, audience
    ) values (
      v_course, v_title, private.jtext(p_payload, 'description', 4000), private.jtext(p_payload, 'instructions', 8000),
      v_due, 'draft', v_lang, v_duration, v_settings, v_uid, v_audience
    ) returning * into v_a;
  else
    update public.assignments set
      title = v_title,
      description = private.jtext(p_payload, 'description', 4000),
      instructions = private.jtext(p_payload, 'instructions', 8000),
      due_at = v_due,
      language = v_lang,
      interview_duration_minutes = v_duration,
      settings = v_settings,
      audience = v_audience
    where id = v_a.id
    returning * into v_a;
  end if;

  -- Recipients (always replaced by the given list; a student who already
  -- submitted keeps access through the submission).
  if v_audience = 'recipients' then
    delete from public.assignment_recipients where assignment_id = v_a.id and student_id <> all (v_recipients);
    insert into public.assignment_recipients (assignment_id, student_id, added_by)
    select v_a.id, r, v_uid from unnest(v_recipients) r
    on conflict do nothing;
  else
    delete from public.assignment_recipients where assignment_id = v_a.id;
  end if;

  -- Rubric version when publishing, or when a published assignment's rubric changes.
  if private.valid_weights(v_weights) and (v_publish or v_a.status = 'published') then
    select * into v_last from public.assignment_rubric_versions
    where assignment_id = v_a.id order by version desc limit 1;
    if not found
       or v_last.weights is distinct from v_weights
       or v_last.preset_key is distinct from v_preset
       or (v_last.snapshot->'details') is distinct from coalesce(p_payload->'details', '{}'::jsonb) then
      v_version := coalesce(v_last.version, 0) + 1;
      insert into public.assignment_rubric_versions (assignment_id, version, preset_key, customized, weights, snapshot, created_by)
      values (
        v_a.id, v_version, v_preset,
        coalesce((p_payload->>'customized')::boolean, true),
        v_weights,
        jsonb_build_object(
          'schema', 'pedagogy-rubric/v1',
          'engineVersion', 'pedagogy-engine/v1',
          'presetKey', v_preset,
          'presetVersion', 'presets-v1',
          'customized', coalesce((p_payload->>'customized')::boolean, true),
          'weights', v_weights,
          'details', coalesce(p_payload->'details', '{}'::jsonb),
          'criteria', (
            select jsonb_agg(jsonb_build_object('key', k, 'weight', (v_weights->>k)::int) || coalesce(p_payload->'details'->k, '{}'::jsonb) order by o)
            from unnest(array['knowledge', 'understanding', 'process', 'critical_thinking', 'reflection', 'presentation']) with ordinality as t(k, o)
          )
        ),
        v_uid
      );
      update public.assignments set rubric_version = v_version where id = v_a.id returning * into v_a;
      perform private.audit('rubric.version', 'assignment', v_a.id, jsonb_build_object('version', v_version, 'weights', v_weights, 'preset', v_preset));
    end if;
  elsif v_a.status = 'published' and not private.valid_weights(v_weights) then
    raise exception 'weights_must_sum_to_100' using errcode = '22023';
  end if;

  if v_publish and v_a.status <> 'published' then
    update public.assignments set status = 'published', published_at = coalesce(published_at, now())
    where id = v_a.id returning * into v_a;
    perform private.audit('assignment.publish', 'assignment', v_a.id,
      jsonb_build_object('audience', v_audience, 'recipients', coalesce(array_length(v_recipients, 1), 0), 'rubric_version', v_a.rubric_version));
  else
    perform private.audit(case when v_is_new then 'assignment.create' else 'assignment.update' end, 'assignment', v_a.id,
      jsonb_build_object('status', v_a.status));
  end if;
  perform set_config('podtask.trusted_write', 'off', true);

  v_status := v_a.status;
  return jsonb_build_object(
    'assignment_id', v_a.id,
    'status', v_status,
    'rubric_version', v_a.rubric_version,
    'warnings', to_jsonb(v_warnings)
  );
end;
$$;
revoke all on function public.lecturer_save_assignment(uuid, jsonb) from public, anon;
grant execute on function public.lecturer_save_assignment(uuid, jsonb) to authenticated;

create or replace function public.lecturer_list_students()
returns jsonb
language plpgsql
security definer
stable
set search_path = public, private
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null or not private.is_lecturer_account(v_uid) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(row_to_json(t)::jsonb order by t.status, t.full_name)
    from (
      select l.id as link_id, l.status, l.source, l.created_at, l.ended_at,
             p.id as student_id, coalesce(p.full_name, '') as full_name, p.email, p.username,
             (select count(*) from public.submissions s join public.assignments a on a.id = s.assignment_id
               where s.student_id = p.id and a.owner_id = v_uid) as submissions,
             (select count(*) from public.interviews i join public.assignments a on a.id = i.assignment_id
               where i.student_id = p.id and a.owner_id = v_uid and i.status = 'completed') as completed
      from public.lecturer_students l
      join public.profiles p on p.id = l.student_id
      where l.lecturer_id = v_uid
    ) t
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.lecturer_list_students() from public, anon;
grant execute on function public.lecturer_list_students() to authenticated;

create or replace function public.lecturer_end_link(p_link_id uuid, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_uid uuid := auth.uid();
  v_link public.lecturer_students%rowtype;
begin
  select * into v_link from public.lecturer_students where id = p_link_id for update;
  if not found or v_link.lecturer_id is distinct from v_uid or not private.account_active(v_uid) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_link.status = 'ended' then return; end if;
  update public.lecturer_students
     set status = 'ended', ended_at = now(), ended_by = v_uid, end_reason = left(nullif(btrim(p_reason), ''), 400)
   where id = p_link_id;
  perform private.audit('link.end', 'lecturer_student', p_link_id,
    jsonb_build_object('lecturer_id', v_link.lecturer_id, 'student_id', v_link.student_id, 'by', 'lecturer'));
end;
$$;
revoke all on function public.lecturer_end_link(uuid, text) from public, anon;
grant execute on function public.lecturer_end_link(uuid, text) to authenticated;

-- Invitations: the token is returned once and stored as a SHA-256 hash.
create or replace function private.token_hash(p_token text)
returns text language sql immutable set search_path = public, private, extensions as $$
  select encode(extensions.digest(convert_to(coalesce(p_token, ''), 'UTF8'), 'sha256'), 'hex');
$$;
revoke all on function private.token_hash(text) from public, anon, authenticated;

create or replace function public.lecturer_create_invitation(
  p_email text default null,
  p_days integer default 14,
  p_max_uses integer default 1,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, private, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_token text;
  v_id uuid;
  v_expires timestamptz;
  v_email text := lower(nullif(btrim(coalesce(p_email, '')), ''));
begin
  if v_uid is null or not private.is_approved_lecturer(v_uid) then
    raise exception 'lecturer_not_approved' using errcode = '42501';
  end if;
  if p_days is null or p_days < 1 or p_days > 90 then raise exception 'invalid_expiry' using errcode = '22023'; end if;
  if p_max_uses is null or p_max_uses < 1 or p_max_uses > 200 then raise exception 'invalid_max_uses' using errcode = '22023'; end if;
  if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'invalid_email' using errcode = '22023'; end if;
  if (select count(*) from public.lecturer_invitations
      where lecturer_id = v_uid and revoked_at is null and expires_at > now() and use_count < max_uses) >= 50 then
    raise exception 'too_many_open_invitations' using errcode = '22023';
  end if;
  v_token := translate(rtrim(encode(extensions.gen_random_bytes(24), 'base64'), '='), '+/', '-_');
  v_expires := now() + make_interval(days => p_days);
  insert into public.lecturer_invitations (lecturer_id, token_hash, email, note, max_uses, expires_at)
  values (v_uid, private.token_hash(v_token), v_email, left(nullif(btrim(coalesce(p_note, '')), ''), 200), p_max_uses, v_expires)
  returning id into v_id;
  perform private.audit('invitation.create', 'invitation', v_id,
    jsonb_build_object('bound_to_email', v_email is not null, 'max_uses', p_max_uses, 'expires_at', v_expires));
  return jsonb_build_object('id', v_id, 'token', v_token, 'expires_at', v_expires);
end;
$$;
revoke all on function public.lecturer_create_invitation(text, integer, integer, text) from public, anon;
grant execute on function public.lecturer_create_invitation(text, integer, integer, text) to authenticated;

create or replace function public.lecturer_revoke_invitation(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_uid uuid := auth.uid();
begin
  update public.lecturer_invitations set revoked_at = now()
  where id = p_id and lecturer_id = v_uid and revoked_at is null;
  if not found then raise exception 'not_found' using errcode = '42704'; end if;
  perform private.audit('invitation.revoke', 'invitation', p_id, '{}'::jsonb);
end;
$$;
revoke all on function public.lecturer_revoke_invitation(uuid) from public, anon;
grant execute on function public.lecturer_revoke_invitation(uuid) to authenticated;

-- Shared validity check; returns (invitation, reason).
create or replace function private.invitation_check(p_token text, p_uid uuid)
returns table (inv public.lecturer_invitations, reason text)
language plpgsql
security definer
stable
set search_path = public, private
as $$
declare
  v public.lecturer_invitations%rowtype;
  v_email text;
begin
  select * into v from public.lecturer_invitations where token_hash = private.token_hash(p_token);
  if not found then return query select null::public.lecturer_invitations, 'invalid'; return; end if;
  if v.revoked_at is not null then return query select v, 'revoked'; return; end if;
  if v.expires_at <= now() then return query select v, 'expired'; return; end if;
  if v.use_count >= v.max_uses then return query select v, 'used_up'; return; end if;
  if not private.is_approved_lecturer(v.lecturer_id) then return query select v, 'lecturer_unavailable'; return; end if;
  if v.lecturer_id = p_uid then return query select v, 'own_invitation'; return; end if;
  if v.email is not null then
    select lower(email) into v_email from public.profiles where id = p_uid;
    if v_email is distinct from v.email then return query select v, 'other_account'; return; end if;
  end if;
  if not exists (select 1 from public.user_access ua where ua.user_id = p_uid and ua.role = 'student' and ua.status = 'active') then
    return query select v, 'not_a_student_account'; return;
  end if;
  return query select v, 'ok';
end;
$$;
revoke all on function private.invitation_check(text, uuid) from public, anon, authenticated;

create or replace function public.invitation_preview(p_token text)
returns jsonb
language plpgsql
security definer
stable
set search_path = public, private
as $$
declare
  v_uid uuid := auth.uid();
  r record;
  v_name text;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  select * into r from private.invitation_check(p_token, v_uid);
  if r.reason = 'invalid' then return jsonb_build_object('valid', false, 'reason', 'invalid'); end if;
  select coalesce(full_name, '') into v_name from public.profiles where id = (r.inv).lecturer_id;
  return jsonb_build_object(
    'valid', r.reason = 'ok',
    'reason', r.reason,
    'lecturer_name', v_name,
    'expires_at', (r.inv).expires_at,
    'already_linked', private.has_active_link((r.inv).lecturer_id, v_uid)
  );
end;
$$;
revoke all on function public.invitation_preview(text) from public, anon;
grant execute on function public.invitation_preview(text) to authenticated;

create or replace function public.accept_invitation(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_uid uuid := auth.uid();
  r record;
  v_link uuid;
  v_fails int;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  select count(*) into v_fails from public.rate_limit_events
  where user_id = v_uid and key = 'invitation_accept_failed' and window_start > now() - interval '1 hour';
  if v_fails >= 10 then raise exception 'rate_limited' using errcode = '54000'; end if;

  select * into r from private.invitation_check(p_token, v_uid);
  -- Already linked to this lecturer through their own invitation: nothing to do.
  if r.reason in ('ok', 'used_up') and private.has_active_link((r.inv).lecturer_id, v_uid) then
    return jsonb_build_object('ok', true, 'status', 'already_linked');
  end if;
  if r.reason <> 'ok' then
    insert into public.rate_limit_events (user_id, key) values (v_uid, 'invitation_accept_failed');
    return jsonb_build_object('ok', false, 'reason', r.reason);
  end if;
  -- Lock the invitation row so concurrent accepts cannot exceed max_uses.
  perform 1 from public.lecturer_invitations where id = (r.inv).id for update;
  if (select use_count >= max_uses from public.lecturer_invitations where id = (r.inv).id) then
    return jsonb_build_object('ok', false, 'reason', 'used_up');
  end if;
  insert into public.lecturer_students (lecturer_id, student_id, source, created_by)
  values ((r.inv).lecturer_id, v_uid, 'invitation', v_uid)
  returning id into v_link;
  update public.lecturer_invitations set use_count = use_count + 1 where id = (r.inv).id;
  insert into public.lecturer_invitation_uses (invitation_id, student_id) values ((r.inv).id, v_uid)
  on conflict do nothing;
  perform private.audit('link.create', 'lecturer_student', v_link,
    jsonb_build_object('lecturer_id', (r.inv).lecturer_id, 'student_id', v_uid, 'source', 'invitation', 'invitation_id', (r.inv).id));
  return jsonb_build_object('ok', true, 'status', 'linked', 'link_id', v_link);
end;
$$;
revoke all on function public.accept_invitation(text) from public, anon;
grant execute on function public.accept_invitation(text) to authenticated;

-- The lecturer's decision on the proposed grade. Adjusting requires a reason;
-- every decision is kept in the history and the audit log.
create or replace function public.lecturer_review_assessment(
  p_interview_id uuid,
  p_decision text,
  p_final_score numeric default null,
  p_criteria jsonb default '{}'::jsonb,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_uid uuid := auth.uid();
  v_i public.interviews%rowtype;
  v_a public.assignments%rowtype;
  v_report public.reports%rowtype;
  v_proposed numeric;
  v_final numeric;
  v_reason text := left(nullif(btrim(coalesce(p_reason, '')), ''), 2000);
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if not private.is_interview_lecturer(p_interview_id, v_uid) or not private.is_approved_lecturer(v_uid) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_decision not in ('approved', 'adjusted', 'returned') then raise exception 'invalid_decision' using errcode = '22023'; end if;
  select * into v_i from public.interviews where id = p_interview_id;
  select * into v_a from public.assignments where id = v_i.assignment_id;
  select * into v_report from public.reports where interview_id = p_interview_id;
  if v_report.id is null then raise exception 'no_proposed_assessment' using errcode = '22023'; end if;
  v_proposed := coalesce(
    (v_report.rubric_result->'pedagogy'->'overall'->>'score')::numeric,
    (v_report.rubric_result->>'overall_score')::numeric
  );
  if p_decision = 'approved' then
    if coalesce(v_report.rubric_result->'pedagogy'->'overall'->>'status', 'complete') <> 'complete' then
      raise exception 'partial_assessment_needs_adjustment' using errcode = '22023';
    end if;
    v_final := v_proposed;
  elsif p_decision = 'adjusted' then
    if p_final_score is null or p_final_score < 0 or p_final_score > 100 then raise exception 'invalid_score' using errcode = '22023'; end if;
    if v_reason is null then raise exception 'reason_required' using errcode = '22023'; end if;
    v_final := round(p_final_score, 1);
  else
    if v_reason is null then raise exception 'reason_required' using errcode = '22023'; end if;
    v_final := null;
  end if;

  insert into public.assessment_reviews (
    interview_id, assignment_id, student_id, reviewer_id, decision, proposed_score, final_score,
    criteria, reason, rubric_version, engine_version, grading_run_id, decided_at
  ) values (
    v_i.id, v_i.assignment_id, v_i.student_id, v_uid, p_decision, v_proposed, v_final,
    coalesce(p_criteria, '{}'::jsonb), v_reason, v_a.rubric_version,
    v_report.rubric_result->'pedagogy'->>'engineVersion',
    nullif(v_report.rubric_result->>'grading_run_id', '')::uuid, now()
  )
  on conflict (interview_id) do update set
    reviewer_id = excluded.reviewer_id, decision = excluded.decision, proposed_score = excluded.proposed_score,
    final_score = excluded.final_score, criteria = excluded.criteria, reason = excluded.reason,
    rubric_version = excluded.rubric_version, engine_version = excluded.engine_version,
    grading_run_id = excluded.grading_run_id, decided_at = excluded.decided_at;
  insert into public.assessment_review_history (interview_id, reviewer_id, decision, proposed_score, final_score, criteria, reason)
  values (v_i.id, v_uid, p_decision, v_proposed, v_final, coalesce(p_criteria, '{}'::jsonb), v_reason);
  perform private.audit(case when p_decision = 'adjusted' then 'grade.change' else 'grade.' || p_decision end, 'interview', v_i.id,
    jsonb_build_object('proposed', v_proposed, 'final', v_final, 'has_reason', v_reason is not null));
  return jsonb_build_object('decision', p_decision, 'proposed_score', v_proposed, 'final_score', v_final);
end;
$$;
revoke all on function public.lecturer_review_assessment(uuid, text, numeric, jsonb, text) from public, anon;
grant execute on function public.lecturer_review_assessment(uuid, text, numeric, jsonb, text) to authenticated;

create or replace function public.request_account_deletion()
returns void
language plpgsql
security definer
set search_path = public, private
as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  update public.user_access set status = 'deletion_requested', deletion_requested_at = now(), updated_at = now()
  where user_id = auth.uid() and status = 'active';
  perform private.audit('account.deletion_requested', 'user', auth.uid(), '{}'::jsonb);
end;
$$;
revoke all on function public.request_account_deletion() from public, anon;
grant execute on function public.request_account_deletion() to authenticated;

-- ===== 11. Super Admin RPCs ==================================================
-- Bootstrap: service role / SQL editor only. There is no public path to it.
create or replace function public.admin_bootstrap_super_admin(p_email text, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_uid uuid;
begin
  select u.id into v_uid from auth.users u where lower(u.email) = lower(btrim(p_email)) and u.email_confirmed_at is not null;
  if v_uid is null then raise exception 'unknown_or_unconfirmed_user' using errcode = '22023'; end if;
  insert into public.platform_admins (user_id, note) values (v_uid, coalesce(p_note, 'bootstrap'))
  on conflict (user_id) do nothing;
  perform private.audit('admin.grant', 'user', v_uid, jsonb_build_object('via', 'bootstrap'));
  return jsonb_build_object('user_id', v_uid, 'granted', true);
end;
$$;
revoke all on function public.admin_bootstrap_super_admin(text, text) from public, anon, authenticated;
grant execute on function public.admin_bootstrap_super_admin(text, text) to service_role;

create or replace function public.admin_overview()
returns jsonb
language plpgsql
security definer
stable
set search_path = public, private
as $$
declare
  v jsonb;
begin
  perform private.require_super_admin();
  select jsonb_build_object(
    'generated_at', now(),
    'users', jsonb_build_object(
      'total', (select count(*) from public.user_access),
      'students', (select count(*) from public.user_access where role = 'student'),
      'guests', (select count(*) from public.user_access where role = 'guest'),
      'lecturers_approved', (select count(*) from public.user_access where role = 'lecturer' and lecturer_approval = 'approved'),
      'lecturers_pending', (select count(*) from public.user_access where role = 'lecturer' and lecturer_approval = 'pending'),
      'suspended', (select count(*) from public.user_access where status = 'suspended'),
      'deletion_requested', (select count(*) from public.user_access where status = 'deletion_requested'),
      'super_admins', (select count(*) from public.platform_admins),
      'new_last_7_days', (select count(*) from public.user_access where created_at > now() - interval '7 days')
    ),
    'links', jsonb_build_object(
      'active', (select count(*) from public.lecturer_students where status = 'active'),
      'ended', (select count(*) from public.lecturer_students where status = 'ended'),
      'open_invitations', (select count(*) from public.lecturer_invitations where revoked_at is null and expires_at > now() and use_count < max_uses)
    ),
    'assignments', jsonb_build_object(
      'published', (select count(*) from public.assignments a join public.courses c on c.id = a.course_id where a.status = 'published' and c.code <> 'PERSONAL'),
      'draft', (select count(*) from public.assignments where status = 'draft'),
      'closed', (select count(*) from public.assignments where status in ('closed', 'archived')),
      'new_style', (select count(*) from public.assignments where owner_id is not null),
      'personal', (select count(*) from public.assignments a join public.courses c on c.id = a.course_id where c.code = 'PERSONAL')
    ),
    'interviews', jsonb_build_object(
      'total', (select count(*) from public.interviews),
      'completed', (select count(*) from public.interviews where status = 'completed'),
      'in_progress', (select count(*) from public.interviews where status = 'in_progress'),
      'stale_in_progress', (select count(*) from public.interviews where status = 'in_progress' and coalesce(started_at, created_at) < now() - interval '2 hours'),
      'started', (select count(*) from public.interviews where status in ('in_progress', 'completed', 'failed', 'cancelled')),
      'guest_last_30_days', (select count(*) from public.interviews i join public.user_access ua on ua.user_id = i.student_id
                              where ua.role = 'guest' and i.created_at > now() - interval '30 days')
    ),
    'reports', jsonb_build_object(
      'ready', (select count(*) from public.reports),
      'needs_human_review', (select count(*) from public.reports where coalesce((rubric_result->>'requires_human_review')::boolean, false)
                                                                  or coalesce((rubric_result->'pedagogy'->>'requiresHumanReview')::boolean, false)),
      'reviewed_by_lecturer', (select count(*) from public.assessment_reviews where decision in ('approved', 'adjusted'))
    ),
    'pipeline', jsonb_build_object(
      'failed_submissions_7d', (select count(*) from public.submissions where status = 'failed' and updated_at > now() - interval '7 days'),
      'grading_dead', (select count(*) from public.grading_jobs where status = 'dead'),
      'grading_queued', (select count(*) from public.grading_jobs where status in ('queued', 'running')),
      'errors_24h', (select count(*) from public.system_events where created_at > now() - interval '1 day' and payload->>'severity' = 'error')
    ),
    'costs', jsonb_build_object(
      'grading_usd_30d', (select round(coalesce(sum(
          coalesce((usage->'evaluate'->>'estimatedCostUsd')::numeric, 0)
        + coalesce((usage->'verify'->>'estimatedCostUsd')::numeric, 0)
        + coalesce((usage->'narrative'->>'estimatedCostUsd')::numeric, 0)), 0), 2)
        from public.grading_runs where created_at > now() - interval '30 days'),
      'live_sessions_usd_30d', (select round(coalesce(sum(coalesce((payload->>'estimated_cost_usd')::numeric, (payload->'metrics'->>'estimatedCostUsd')::numeric, 0)), 0), 2)
        from public.system_events where event_type = 'live.session.report' and created_at > now() - interval '30 days'),
      'coverage_note', 'partial: grading runs and GPT-Live sessions only; document preparation and Realtime voice are not metered'
    )
  ) into v;
  return v;
end;
$$;
revoke all on function public.admin_overview() from public, anon;
grant execute on function public.admin_overview() to authenticated;

create or replace function public.admin_list_users(
  p_search text default null,
  p_role text default null,
  p_status text default null,
  p_limit integer default 50,
  p_offset integer default 0
)
returns jsonb
language plpgsql
security definer
stable
set search_path = public, private
as $$
declare
  v_q text := nullif(lower(btrim(coalesce(p_search, ''))), '');
  v_rows jsonb;
  v_total int;
begin
  perform private.require_super_admin();
  with base as (
    select p.id, p.full_name, p.email, p.username, p.created_at,
           ua.role, ua.status, ua.lecturer_approval,
           u.last_sign_in_at,
           exists (select 1 from public.platform_admins pa where pa.user_id = p.id) as is_super_admin,
           (select count(*) from public.lecturer_students l where (l.lecturer_id = p.id or l.student_id = p.id) and l.status = 'active') as active_links
    from public.profiles p
    join public.user_access ua on ua.user_id = p.id
    left join auth.users u on u.id = p.id
    where (v_q is null or lower(coalesce(p.full_name, '')) like '%' || v_q || '%' or lower(p.email) like '%' || v_q || '%' or coalesce(p.username, '') like '%' || v_q || '%')
      and (p_role is null or p_role = '' or (p_role = 'pending' and ua.role = 'lecturer' and ua.lecturer_approval = 'pending') or ua.role::text = p_role
           or (p_role = 'super_admin' and exists (select 1 from public.platform_admins pa where pa.user_id = p.id)))
      and (p_status is null or p_status = '' or ua.status::text = p_status)
  )
  select (select count(*) from base),
         coalesce((select jsonb_agg(row_to_json(b)::jsonb order by b.created_at desc)
                   from (select * from base order by created_at desc limit least(greatest(coalesce(p_limit, 50), 1), 200) offset greatest(coalesce(p_offset, 0), 0)) b), '[]'::jsonb)
    into v_total, v_rows;
  return jsonb_build_object('total', v_total, 'rows', v_rows);
end;
$$;
revoke all on function public.admin_list_users(text, text, text, integer, integer) from public, anon;
grant execute on function public.admin_list_users(text, text, text, integer, integer) to authenticated;

create or replace function public.admin_user_detail(p_user_id uuid)
returns jsonb
language plpgsql
security definer
stable
set search_path = public, private
as $$
declare
  v jsonb;
begin
  perform private.require_super_admin();
  select jsonb_build_object(
    'profile', jsonb_build_object('id', p.id, 'full_name', p.full_name, 'email', p.email, 'username', p.username,
                                  'locale', p.locale, 'created_at', p.created_at, 'last_sign_in_at', u.last_sign_in_at,
                                  'email_confirmed', u.email_confirmed_at is not null),
    'access', to_jsonb(ua) - 'user_id',
    'is_super_admin', exists (select 1 from public.platform_admins pa where pa.user_id = p.id),
    'as_lecturer', jsonb_build_object(
      'links', coalesce((select jsonb_agg(jsonb_build_object('link_id', l.id, 'student_id', l.student_id, 'name', sp.full_name, 'email', sp.email,
                                                            'status', l.status, 'source', l.source, 'created_at', l.created_at, 'ended_at', l.ended_at) order by l.created_at desc)
                         from public.lecturer_students l join public.profiles sp on sp.id = l.student_id where l.lecturer_id = p.id), '[]'::jsonb),
      'assignments', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'title', a.title, 'status', a.status,
                                                                  'preset', a.settings->'pedagogy'->>'preset_key', 'rubric_version', a.rubric_version,
                                                                  'submissions', (select count(*) from public.submissions s where s.assignment_id = a.id),
                                                                  'completed', (select count(*) from public.interviews i where i.assignment_id = a.id and i.status = 'completed')) order by a.created_at desc)
                               from public.assignments a where a.owner_id = p.id), '[]'::jsonb)
    ),
    'as_student', jsonb_build_object(
      'links', coalesce((select jsonb_agg(jsonb_build_object('link_id', l.id, 'lecturer_id', l.lecturer_id, 'name', lp.full_name, 'email', lp.email,
                                                            'status', l.status, 'source', l.source, 'created_at', l.created_at, 'ended_at', l.ended_at) order by l.created_at desc)
                         from public.lecturer_students l join public.profiles lp on lp.id = l.lecturer_id where l.student_id = p.id), '[]'::jsonb),
      'work', coalesce((select jsonb_agg(jsonb_build_object('assignment_id', a.id, 'title', a.title, 'submission_status', s.status,
                                                           'interview_status', i.status, 'submitted_at', s.submitted_at) order by s.submitted_at desc)
                        from public.submissions s join public.assignments a on a.id = s.assignment_id
                        left join public.interviews i on i.submission_id = s.id
                        where s.student_id = p.id), '[]'::jsonb)
    ),
    'audit', coalesce((select jsonb_agg(jsonb_build_object('id', al.id, 'at', al.occurred_at, 'action', al.action, 'actor_kind', al.actor_kind, 'details', al.details) order by al.id desc)
                       from (select * from public.audit_log where target_id = p.id or actor_id = p.id order by id desc limit 30) al), '[]'::jsonb)
  ) into v
  from public.profiles p
  join public.user_access ua on ua.user_id = p.id
  left join auth.users u on u.id = p.id
  where p.id = p_user_id;
  if v is null then raise exception 'not_found' using errcode = '42704'; end if;
  return v;
end;
$$;
revoke all on function public.admin_user_detail(uuid) from public, anon;
grant execute on function public.admin_user_detail(uuid) to authenticated;

create or replace function public.admin_set_lecturer_approval(p_user_id uuid, p_decision text, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_old public.lecturer_approval;
begin
  perform private.require_super_admin();
  if p_decision not in ('approved', 'rejected', 'pending') then raise exception 'invalid_decision' using errcode = '22023'; end if;
  select lecturer_approval into v_old from public.user_access where user_id = p_user_id and role = 'lecturer' for update;
  if not found then raise exception 'not_a_lecturer_account' using errcode = '22023'; end if;
  update public.user_access
     set lecturer_approval = p_decision::public.lecturer_approval,
         approved_at = case when p_decision = 'approved' then now() else approved_at end,
         approved_by = case when p_decision = 'approved' then auth.uid() else approved_by end,
         decision_note = left(nullif(btrim(coalesce(p_note, '')), ''), 600),
         updated_at = now()
   where user_id = p_user_id;
  perform private.audit('lecturer.' || p_decision, 'user', p_user_id, jsonb_build_object('from', v_old, 'note', left(coalesce(p_note, ''), 200)));
  return jsonb_build_object('user_id', p_user_id, 'lecturer_approval', p_decision);
end;
$$;
revoke all on function public.admin_set_lecturer_approval(uuid, text, text) from public, anon;
grant execute on function public.admin_set_lecturer_approval(uuid, text, text) to authenticated;

create or replace function public.admin_set_role(p_user_id uuid, p_role text, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_old public.platform_role;
begin
  perform private.require_super_admin();
  if p_role not in ('student', 'lecturer') then raise exception 'invalid_role' using errcode = '22023'; end if;
  select role into v_old from public.user_access where user_id = p_user_id for update;
  if not found then raise exception 'not_found' using errcode = '42704'; end if;
  if v_old = 'guest' then raise exception 'guest_accounts_cannot_change_role' using errcode = '22023'; end if;
  update public.user_access
     set role = p_role::public.platform_role,
         lecturer_approval = case when p_role = 'lecturer' then 'approved'::public.lecturer_approval else 'none'::public.lecturer_approval end,
         approved_at = case when p_role = 'lecturer' then now() else null end,
         approved_by = case when p_role = 'lecturer' then auth.uid() else null end,
         updated_at = now()
   where user_id = p_user_id;
  perform private.audit('role.change', 'user', p_user_id, jsonb_build_object('from', v_old, 'to', p_role, 'note', left(coalesce(p_note, ''), 200)));
  return jsonb_build_object('user_id', p_user_id, 'role', p_role);
end;
$$;
revoke all on function public.admin_set_role(uuid, text, text) from public, anon;
grant execute on function public.admin_set_role(uuid, text, text) to authenticated;

-- Suspension blocks protected actions at once (account_active checks) and
-- new sign-ins / token refreshes (auth ban + sessions revoked). An access
-- token already issued stays valid until it expires (at most one hour) for
-- reads that RLS allows; every write path checks account_active.
create or replace function public.admin_set_account_status(p_user_id uuid, p_status text, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_old public.account_status;
  v_auth text := 'ok';
begin
  perform private.require_super_admin();
  if p_status not in ('active', 'suspended') then raise exception 'invalid_status' using errcode = '22023'; end if;
  if p_user_id = auth.uid() then raise exception 'cannot_change_own_status' using errcode = '22023'; end if;
  if p_status = 'suspended' and nullif(btrim(coalesce(p_reason, '')), '') is null then raise exception 'reason_required' using errcode = '22023'; end if;
  select status into v_old from public.user_access where user_id = p_user_id for update;
  if not found then raise exception 'not_found' using errcode = '42704'; end if;
  update public.user_access
     set status = p_status::public.account_status,
         suspended_at = case when p_status = 'suspended' then now() else null end,
         suspended_by = case when p_status = 'suspended' then auth.uid() else null end,
         suspension_reason = case when p_status = 'suspended' then left(btrim(p_reason), 600) else null end,
         updated_at = now()
   where user_id = p_user_id;
  begin
    update auth.users set banned_until = case when p_status = 'suspended' then 'infinity'::timestamptz else null end where id = p_user_id;
    if p_status = 'suspended' then
      delete from auth.sessions where user_id = p_user_id;
    end if;
  exception when others then
    v_auth := 'auth_update_failed';
  end;
  perform private.audit(case when p_status = 'suspended' then 'user.suspend' else 'user.reactivate' end, 'user', p_user_id,
    jsonb_build_object('from', v_old, 'reason', left(coalesce(p_reason, ''), 200), 'auth', v_auth));
  return jsonb_build_object('user_id', p_user_id, 'status', p_status, 'auth', v_auth);
end;
$$;
revoke all on function public.admin_set_account_status(uuid, text, text) from public, anon;
grant execute on function public.admin_set_account_status(uuid, text, text) to authenticated;

create or replace function public.admin_link(p_lecturer_id uuid, p_student_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_link uuid;
begin
  perform private.require_super_admin();
  if not exists (select 1 from public.user_access where user_id = p_lecturer_id and role = 'lecturer') then
    raise exception 'not_a_lecturer_account' using errcode = '22023';
  end if;
  if not exists (select 1 from public.user_access where user_id = p_student_id and role = 'student') then
    raise exception 'not_a_student_account' using errcode = '22023';
  end if;
  select id into v_link from public.lecturer_students where lecturer_id = p_lecturer_id and student_id = p_student_id and status = 'active';
  if v_link is not null then return jsonb_build_object('link_id', v_link, 'status', 'already_linked'); end if;
  insert into public.lecturer_students (lecturer_id, student_id, source, created_by)
  values (p_lecturer_id, p_student_id, 'admin', auth.uid())
  returning id into v_link;
  perform private.audit('link.create', 'lecturer_student', v_link,
    jsonb_build_object('lecturer_id', p_lecturer_id, 'student_id', p_student_id, 'source', 'admin'));
  return jsonb_build_object('link_id', v_link, 'status', 'linked');
end;
$$;
revoke all on function public.admin_link(uuid, uuid) from public, anon;
grant execute on function public.admin_link(uuid, uuid) to authenticated;

create or replace function public.admin_unlink(p_link_id uuid, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_link public.lecturer_students%rowtype;
begin
  perform private.require_super_admin();
  select * into v_link from public.lecturer_students where id = p_link_id for update;
  if not found then raise exception 'not_found' using errcode = '42704'; end if;
  if v_link.status = 'ended' then return; end if;
  update public.lecturer_students
     set status = 'ended', ended_at = now(), ended_by = auth.uid(), end_reason = left(nullif(btrim(coalesce(p_reason, '')), ''), 400)
   where id = p_link_id;
  perform private.audit('link.end', 'lecturer_student', p_link_id,
    jsonb_build_object('lecturer_id', v_link.lecturer_id, 'student_id', v_link.student_id, 'by', 'super_admin'));
end;
$$;
revoke all on function public.admin_unlink(uuid, text) from public, anon;
grant execute on function public.admin_unlink(uuid, text) to authenticated;

create or replace function public.admin_set_super_admin(p_user_id uuid, p_grant boolean)
returns jsonb
language plpgsql
security definer
set search_path = public, private
as $$
begin
  perform private.require_super_admin();
  if p_grant then
    if not exists (select 1 from public.user_access where user_id = p_user_id and status = 'active' and role <> 'guest') then
      raise exception 'not_eligible' using errcode = '22023';
    end if;
    insert into public.platform_admins (user_id, granted_by) values (p_user_id, auth.uid()) on conflict do nothing;
    perform private.audit('admin.grant', 'user', p_user_id, '{}'::jsonb);
  else
    if p_user_id = auth.uid() then raise exception 'cannot_revoke_self' using errcode = '22023'; end if;
    delete from public.platform_admins where user_id = p_user_id;
    perform private.audit('admin.revoke', 'user', p_user_id, '{}'::jsonb);
  end if;
  return jsonb_build_object('user_id', p_user_id, 'is_super_admin', p_grant);
end;
$$;
revoke all on function public.admin_set_super_admin(uuid, boolean) from public, anon;
grant execute on function public.admin_set_super_admin(uuid, boolean) to authenticated;

create or replace function public.admin_list_assignments(
  p_status text default null,
  p_search text default null,
  p_limit integer default 50,
  p_offset integer default 0
)
returns jsonb
language plpgsql
security definer
stable
set search_path = public, private
as $$
declare
  v_q text := nullif(lower(btrim(coalesce(p_search, ''))), '');
  v_rows jsonb;
  v_total int;
begin
  perform private.require_super_admin();
  with base as (
    select a.id, a.title, a.status, a.created_at, a.published_at, a.audience, a.rubric_version,
           a.settings->'pedagogy'->>'preset_key' as preset_key,
           (a.owner_id is not null) as new_style,
           coalesce(op.full_name, c.lecturer_name) as owner_name, a.owner_id,
           c.code as course_code,
           (select count(*) from public.assignment_recipients r where r.assignment_id = a.id) as recipients,
           (select count(*) from public.submissions s where s.assignment_id = a.id) as submissions,
           (select count(*) from public.submissions s where s.assignment_id = a.id and s.status = 'failed') as failed_submissions,
           (select count(*) from public.interviews i where i.assignment_id = a.id and i.status = 'completed') as completed
    from public.assignments a
    join public.courses c on c.id = a.course_id
    left join public.profiles op on op.id = a.owner_id
    where c.code <> 'PERSONAL'
      and (p_status is null or p_status = '' or a.status::text = p_status)
      and (v_q is null or lower(a.title) like '%' || v_q || '%' or lower(coalesce(op.full_name, c.lecturer_name, '')) like '%' || v_q || '%')
  )
  select (select count(*) from base),
         coalesce((select jsonb_agg(row_to_json(b)::jsonb order by b.created_at desc)
                   from (select * from base order by created_at desc limit least(greatest(coalesce(p_limit, 50), 1), 200) offset greatest(coalesce(p_offset, 0), 0)) b), '[]'::jsonb)
    into v_total, v_rows;
  return jsonb_build_object('total', v_total, 'rows', v_rows);
end;
$$;
revoke all on function public.admin_list_assignments(text, text, integer, integer) from public, anon;
grant execute on function public.admin_list_assignments(text, text, integer, integer) to authenticated;

-- Quality and monitoring: aggregates only, no student content.
create or replace function public.admin_quality_overview(p_days integer default 30)
returns jsonb
language plpgsql
security definer
stable
set search_path = public, private
as $$
declare
  v_since timestamptz := now() - make_interval(days => least(greatest(coalesce(p_days, 30), 1), 365));
  v jsonb;
begin
  perform private.require_super_admin();
  with plans as (
    select ip.plan, ip.created_at from public.interview_plans ip where ip.created_at > v_since
  ), grounded as (
    select plan from plans where plan->'grounding' is not null
  )
  select jsonb_build_object(
    'since', v_since,
    'plans', (select count(*) from plans),
    'grounded_plans', (select count(*) from grounded),
    'legacy_plans', (select count(*) from plans where plan->'grounding' is null),
    'questions_generated', (select coalesce(sum((plan->'grounding'->'validation'->>'generated')::int), 0) from grounded),
    'questions_rejected', (select coalesce(sum((plan->'grounding'->'validation'->>'rejected')::int), 0) from grounded),
    'questions_repaired', (select coalesce(sum((plan->'grounding'->'validation'->>'repaired')::int), 0) from grounded),
    'rejected_by_issue', coalesce((select jsonb_object_agg(k, n) from (
        select e.key as k, sum(e.value::text::int) as n
        from grounded, jsonb_each(coalesce(plan->'grounding'->'validation'->'rejectedByIssue', '{}'::jsonb)) e
        group by e.key) s), '{}'::jsonb),
    'plan_warnings', coalesce((select jsonb_object_agg(k, n) from (
        select split_part(w, ':', 1) as k, count(*) as n
        from grounded, jsonb_array_elements_text(coalesce(plan->'grounding'->'warnings', '[]'::jsonb)) w
        group by 1) s), '{}'::jsonb),
    'document_quality', coalesce((select jsonb_object_agg(k, n) from (
        select coalesce(plan->'grounding'->'document'->'quality'->>'status', 'unknown') as k, count(*) as n
        from grounded group by 1) s), '{}'::jsonb),
    'injection_suspected', (select count(*) from grounded where coalesce((plan->'grounding'->'document'->>'injectionSignals')::int, 0) > 0),
    'submission_failures', coalesce((select jsonb_object_agg(k, n) from (
        select coalesce(split_part(failure_reason, ':', 1), 'unknown') as k, count(*) as n
        from public.submissions where status = 'failed' and updated_at > v_since group by 1) s), '{}'::jsonb),
    'interrupted_interviews', (select count(*) from public.interviews where status = 'in_progress' and coalesce(started_at, created_at) < now() - interval '2 hours' and created_at > v_since),
    'grading', jsonb_build_object(
      'dead_jobs', (select count(*) from public.grading_jobs where status = 'dead' and created_at > v_since),
      'failed_runs', (select count(*) from public.grading_runs where status = 'failed' and created_at > v_since),
      'engine_versions', coalesce((select jsonb_object_agg(k, n) from (
          select rubric_version || ' / ' || scoring_version as k, count(*) as n from public.grading_runs where created_at > v_since group by 1) s), '{}'::jsonb)
    ),
    'human_review', jsonb_build_object(
      'flagged_reports', (select count(*) from public.reports where created_at > v_since and (
          coalesce((rubric_result->>'requires_human_review')::boolean, false)
          or coalesce((rubric_result->'pedagogy'->>'requiresHumanReview')::boolean, false))),
      'partial_assessments', (select count(*) from public.reports where created_at > v_since and rubric_result->'pedagogy'->'overall'->>'status' in ('partial', 'insufficient')),
      'off_scope_host_questions', (select coalesce(sum((rubric_result->'pedagogy'->'scopeAudit'->>'offScope')::int), 0) from public.reports where created_at > v_since)
    ),
    'rubric_versions', coalesce((select jsonb_object_agg(k, n) from (
        select coalesce(preset_key, 'custom') || case when customized then ' (customised)' else '' end as k, count(*) as n
        from public.assignment_rubric_versions where created_at > v_since group by 1) s), '{}'::jsonb)
  ) into v;
  return v;
end;
$$;
revoke all on function public.admin_quality_overview(integer) from public, anon;
grant execute on function public.admin_quality_overview(integer) to authenticated;

-- Justified-need access to sensitive content: a reason is required and the
-- read is written to the audit log before anything is returned.
create or replace function public.admin_read_interview_transcript(p_interview_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  perform private.require_super_admin();
  if char_length(v_reason) < 10 then raise exception 'reason_required' using errcode = '22023'; end if;
  if not exists (select 1 from public.interviews where id = p_interview_id) then raise exception 'not_found' using errcode = '42704'; end if;
  perform private.audit('sensitive.read', 'interview', p_interview_id, jsonb_build_object('what', 'transcript', 'reason', left(v_reason, 400)));
  return coalesce((
    select jsonb_agg(jsonb_build_object('at', m.created_at, 'speaker', m.speaker, 'type', m.message_type, 'content', m.content) order by m.created_at)
    from public.interview_messages m where m.interview_id = p_interview_id
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.admin_read_interview_transcript(uuid, text) from public, anon;
grant execute on function public.admin_read_interview_transcript(uuid, text) to authenticated;

create or replace function public.admin_audit_log(
  p_action text default null,
  p_target_id uuid default null,
  p_actor_id uuid default null,
  p_before_id bigint default null,
  p_limit integer default 100
)
returns jsonb
language plpgsql
security definer
stable
set search_path = public, private
as $$
begin
  perform private.require_super_admin();
  return coalesce((
    select jsonb_agg(row_to_json(t)::jsonb order by t.id desc)
    from (
      select al.id, al.occurred_at, al.actor_id, ap.full_name as actor_name, al.actor_kind, al.action,
             al.target_type, al.target_id,
             case when al.target_type = 'user' then (select coalesce(tp.full_name, tp.email) from public.profiles tp where tp.id = al.target_id)
                  when al.target_type = 'assignment' then (select a.title from public.assignments a where a.id = al.target_id)
                  else null end as target_label,
             al.details
      from public.audit_log al
      left join public.profiles ap on ap.id = al.actor_id
      where (p_action is null or p_action = '' or al.action like p_action || '%')
        and (p_target_id is null or al.target_id = p_target_id)
        and (p_actor_id is null or al.actor_id = p_actor_id)
        and (p_before_id is null or al.id < p_before_id)
      order by al.id desc
      limit least(greatest(coalesce(p_limit, 100), 1), 500)
    ) t
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.admin_audit_log(text, uuid, uuid, bigint, integer) from public, anon;
grant execute on function public.admin_audit_log(text, uuid, uuid, bigint, integer) to authenticated;

create or replace function public.admin_get_settings()
returns jsonb
language plpgsql
security definer
stable
set search_path = public, private
as $$
begin
  perform private.require_super_admin();
  return coalesce((select jsonb_object_agg(key, jsonb_build_object('value', value, 'version', version, 'is_public', is_public, 'updated_at', updated_at))
                   from public.system_settings), '{}'::jsonb);
end;
$$;
revoke all on function public.admin_get_settings() from public, anon;
grant execute on function public.admin_get_settings() to authenticated;

create or replace function public.admin_update_setting(p_key text, p_value jsonb, p_expected_version integer)
returns jsonb
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_row public.system_settings%rowtype;
  k text;
begin
  perform private.require_super_admin();
  select * into v_row from public.system_settings where key = p_key for update;
  if not found then raise exception 'unknown_setting' using errcode = '22023'; end if;
  if v_row.version <> p_expected_version then raise exception 'stale_version' using errcode = '40001'; end if;
  if p_value is null or jsonb_typeof(p_value) <> 'object' then raise exception 'invalid_value' using errcode = '22023'; end if;
  if p_key = 'pedagogy_presets' then
    foreach k in array array['knowledge_understanding', 'learning_process', 'higher_order'] loop
      if not private.valid_weights(p_value->k->'weights') then raise exception 'preset_weights_must_sum_to_100' using errcode = '22023'; end if;
    end loop;
  elsif p_key = 'interview_engine' then
    if coalesce((p_value->>'max_question_count')::int, 0) not between 3 and 10
       or coalesce((p_value->>'default_question_count')::int, 0) not between 3 and coalesce((p_value->>'max_question_count')::int, 0)
       or coalesce((p_value->>'max_duration_minutes')::int, 0) not between 5 and 60 then
      raise exception 'invalid_interview_engine' using errcode = '22023';
    end if;
  elsif p_key = 'results_policy' then
    if p_value->>'default_visibility' not in ('after_approval', 'immediate', 'hidden') then raise exception 'invalid_results_policy' using errcode = '22023'; end if;
  elsif p_key = 'lecturer_registration' then
    if p_value->>'mode' not in ('approval_required', 'closed') then raise exception 'invalid_registration_mode' using errcode = '22023'; end if;
  end if;
  insert into public.system_settings_history (key, value, version, changed_by) values (v_row.key, v_row.value, v_row.version, auth.uid());
  update public.system_settings set value = p_value, version = version + 1, updated_by = auth.uid(), updated_at = now() where key = p_key;
  perform private.audit('settings.update', 'setting', null, jsonb_build_object('key', p_key, 'from_version', v_row.version));
  return jsonb_build_object('key', p_key, 'version', v_row.version + 1);
end;
$$;
revoke all on function public.admin_update_setting(text, jsonb, integer) from public, anon;
grant execute on function public.admin_update_setting(text, jsonb, integer) to authenticated;

-- ===== 12. Student-facing additions ==========================================
-- A student sees the workspace course of an assignment addressed to them
-- (course name and lecturer name on their dashboard), nothing else of it.
create or replace function private.student_sees_workspace_course(p_course uuid, p_uid uuid default auth.uid())
returns boolean language sql security definer stable set search_path = public, private as $$
  select exists (
    select 1 from public.assignments a
    where a.course_id = p_course and a.owner_id is not null and private.student_sees_assignment(a.id, p_uid)
  );
$$;
revoke all on function private.student_sees_workspace_course(uuid, uuid) from public, anon;
grant execute on function private.student_sees_workspace_course(uuid, uuid) to authenticated, service_role;

drop policy if exists "course_workspace_student_select" on public.courses;
create policy "course_workspace_student_select" on public.courses for select to authenticated
  using (code like 'WS-%' and private.student_sees_workspace_course(id));

-- "My lecturers" (spec §15): names of the student's lecturers and since when.
create or replace function public.student_my_lecturers()
returns jsonb
language sql
security definer
stable
set search_path = public, private
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'lecturer_name', coalesce(p.full_name, ''),
           'status', l.status,
           'since', l.created_at,
           'ended_at', l.ended_at
         ) order by l.status, l.created_at desc), '[]'::jsonb)
  from public.lecturer_students l
  join public.profiles p on p.id = l.lecturer_id
  where l.student_id = auth.uid();
$$;
revoke all on function public.student_my_lecturers() from public, anon;
grant execute on function public.student_my_lecturers() to authenticated;
