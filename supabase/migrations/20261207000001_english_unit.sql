-- English Unit (podtask.org/englishunit): the unit's own tables.
--
-- Purely additive: only `eu_*` objects and two private storage buckets. No
-- existing table, function, policy or default privilege is changed.
--
-- Columns mirror `supabase/functions/_shared/english-unit/tables.ts` and the
-- column map `sql-schema.ts` (kinds, nulls, closed sets of values); a test
-- (`tests/english-unit/sql-store.test.ts`) compares a database built from the
-- whole migration chain with that map.
--
-- Access: the `eu` edge function is the only door. It verifies the user's
-- token and reaches these tables with the server's own credentials; every
-- rule (who may read or do what) is in its use cases. So the tables have
-- row level security on, no policies, and no privileges for `anon` or
-- `authenticated`: a browser holding the public key can read nothing here.
-- Policies that let a student read "her own rows" are deliberately absent:
-- they would bypass what the views withhold (results not yet visible,
-- answer keys, the confidential bank, review flags).
--
-- Append-only tables (evaluations, reviews, consents, learning evidence,
-- voice metrics, the audit log) are protected by the store, which refuses
-- updates and deletes, and here by privileges: the service role cannot
-- update or delete them (so the `eu` function runs its statements as
-- `service_role`, never as the owner). No trigger blocks a delete, because deleting an
-- account (`delete from auth.users`) has to take a student's rows with it,
-- through the `on delete cascade` keys below. Erasure on request goes
-- through `eu_purge_student`.
--
-- A hidden `seq` column on every table keeps the order rows were written in,
-- which the store uses as the default order and to break ties.

-- ------------------------------------------------------------------
-- People
-- ------------------------------------------------------------------

create table public.eu_students (
  user_id uuid primary key references auth.users(id) on delete cascade,
  institution_id uuid,
  grade integer check (grade in (10, 11, 12)),
  unit_level integer not null check (unit_level in (4, 5)),
  ui_language text not null check (ui_language in ('he', 'en')),
  feedback_language text not null check (feedback_language in ('he', 'en')),
  onboarded_at timestamp with time zone,
  accommodations jsonb not null check (jsonb_typeof(accommodations) = 'object'),
  created_at timestamp with time zone not null,
  updated_at timestamp with time zone not null,
  seq bigint generated always as identity
);

create table public.eu_classes (
  id uuid primary key,
  institution_id uuid not null,
  teacher_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  unit_level integer not null check (unit_level in (4, 5)),
  grade integer check (grade in (10, 11, 12)),
  join_code_hash text,
  status text not null check (status in ('active', 'archived')),
  created_at timestamp with time zone not null,
  updated_at timestamp with time zone not null,
  seq bigint generated always as identity
);

create table public.eu_class_members (
  id uuid primary key,
  class_id uuid not null references public.eu_classes(id) on delete cascade,
  student_id uuid not null references auth.users(id) on delete cascade,
  status text not null check (status in ('active', 'removed')),
  joined_at timestamp with time zone not null,
  removed_at timestamp with time zone,
  seq bigint generated always as identity
);

create table public.eu_staff (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('content_admin', 'eu_admin')),
  granted_by uuid,
  granted_at timestamp with time zone not null,
  seq bigint generated always as identity
);

-- ------------------------------------------------------------------
-- Consent (append-only: the latest row per student and scope decides)
-- ------------------------------------------------------------------

create table public.eu_consents (
  id uuid primary key,
  student_id uuid not null references auth.users(id) on delete cascade,
  scope text not null check (scope in ('notice', 'ai_processing')),
  decision text not null check (decision in ('granted', 'withdrawn')),
  basis text not null check (basis in ('student', 'guardian', 'school', 'staff')),
  notice_version text not null,
  recorded_by uuid,
  evidence jsonb not null check (jsonb_typeof(evidence) = 'object'),
  created_at timestamp with time zone not null,
  seq bigint generated always as identity
);

create table public.eu_guardian_links (
  id uuid primary key,
  student_id uuid not null references auth.users(id) on delete cascade,
  token_hash text not null,
  expires_at timestamp with time zone not null,
  used_at timestamp with time zone,
  created_at timestamp with time zone not null,
  seq bigint generated always as identity
);

-- ------------------------------------------------------------------
-- The personal project (Part B)
-- ------------------------------------------------------------------

create table public.eu_projects (
  id uuid primary key,
  student_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  details jsonb not null check (jsonb_typeof(details) = 'object'),
  document_path text,
  document_name text,
  analysis_status text not null check (analysis_status in ('none', 'pending', 'ready', 'failed', 'flagged')),
  facts jsonb not null check (jsonb_typeof(facts) = 'array'),
  analysis_meta jsonb check (jsonb_typeof(analysis_meta) = 'object'),
  corrections jsonb not null check (jsonb_typeof(corrections) = 'array'),
  created_at timestamp with time zone not null,
  updated_at timestamp with time zone not null,
  seq bigint generated always as identity
);

-- ------------------------------------------------------------------
-- Content: question sets and videos
-- ------------------------------------------------------------------

create table public.eu_videos (
  id uuid primary key,
  key text not null,
  title text not null,
  source_url text not null,
  provider text not null check (provider in ('youtube', 'private')),
  provider_ref text not null,
  creator text not null,
  rights_status text not null check (rights_status in ('embed_only', 'licensed', 'unverified', 'not_permitted')),
  rights_notes text not null,
  official_reference text,
  duration_seconds double precision,
  playback_start double precision not null,
  playback_end double precision,
  cefr_level text check (cefr_level in ('A2', 'B1', 'B2')),
  levels jsonb not null check (jsonb_typeof(levels) = 'array'),
  transcript text,
  transcript_status text not null check (transcript_status in ('not_stored', 'stored_with_permission', 'own_recording')),
  events jsonb not null check (jsonb_typeof(events) = 'array'),
  visual_summary text not null,
  spoken_summary text not null,
  main_idea text not null,
  key_facts jsonb not null check (jsonb_typeof(key_facts) = 'array'),
  vocabulary jsonb not null check (jsonb_typeof(vocabulary) = 'array'),
  analysis_meta jsonb check (jsonb_typeof(analysis_meta) = 'object'),
  availability jsonb check (jsonb_typeof(availability) = 'object'),
  bank text not null check (bank in ('practice', 'confidential')),
  review_status text not null check (review_status in ('ai_draft', 'in_review', 'approved', 'rejected')),
  publication_status text not null check (publication_status in ('draft', 'published', 'disabled')),
  content_version integer not null check (content_version >= 1),
  created_by uuid,
  reviewed_by uuid,
  reviewed_at timestamp with time zone,
  created_at timestamp with time zone not null,
  updated_at timestamp with time zone not null,
  seq bigint generated always as identity
);

create table public.eu_question_sets (
  id uuid primary key,
  key text not null,
  part text not null check (part in ('A', 'B', 'C')),
  set_no integer check (set_no in (1, 2)),
  video_id uuid references public.eu_videos(id),
  levels jsonb not null check (jsonb_typeof(levels) = 'array'),
  topic text not null,
  skills jsonb not null check (jsonb_typeof(skills) = 'array'),
  intro text not null,
  questions jsonb not null check (jsonb_typeof(questions) = 'array' and jsonb_array_length(questions) = 2),
  keywords jsonb check (jsonb_typeof(keywords) = 'array'),
  answer_key jsonb check (jsonb_typeof(answer_key) = 'object'),
  support jsonb check (jsonb_typeof(support) = 'object'),
  sensitive boolean not null,
  bank text not null check (bank in ('practice', 'confidential')),
  origin text not null check (origin in ('builtin', 'authored', 'ai_generated')),
  review_status text not null check (review_status in ('ai_draft', 'in_review', 'approved', 'rejected')),
  publication_status text not null check (publication_status in ('draft', 'published', 'disabled')),
  content_version integer not null check (content_version >= 1),
  created_by uuid,
  reviewed_by uuid,
  reviewed_at timestamp with time zone,
  created_at timestamp with time zone not null,
  updated_at timestamp with time zone not null,
  seq bigint generated always as identity
);

-- ------------------------------------------------------------------
-- Sessions, responses, evaluations
-- ------------------------------------------------------------------

create table public.eu_sessions (
  id uuid primary key,
  student_id uuid not null references auth.users(id) on delete cascade,
  mode text not null check (mode in ('learning', 'practice', 'exam')),
  kind text not null check (kind in ('intro', 'part', 'focus', 'simulation')),
  unit_level integer not null check (unit_level in (4, 5)),
  rubric_id text not null,
  form jsonb not null check (jsonb_typeof(form) = 'array'),
  goal jsonb check (jsonb_typeof(goal) = 'object'),
  status text not null check (status in ('created', 'active', 'completed', 'abandoned', 'interrupted')),
  voice_engine text not null check (voice_engine in ('realtime', 'live', 'none')),
  time_limit_seconds double precision,
  started_at timestamp with time zone,
  ended_at timestamp with time zone,
  created_at timestamp with time zone not null,
  seq bigint generated always as identity
);

create table public.eu_responses (
  id uuid primary key,
  session_id uuid not null references public.eu_sessions(id) on delete cascade,
  student_id uuid not null references auth.users(id) on delete cascade,
  response_key text not null check (response_key in ('A', 'B', 'C1', 'C2')),
  question_set_id uuid not null references public.eu_question_sets(id),
  content_version integer not null check (content_version >= 1),
  attempt integer not null check (attempt >= 1),
  -- At most two files per answer, as in the exam.
  files jsonb not null check (jsonb_typeof(files) = 'array' and jsonb_array_length(files) <= 2),
  signal jsonb check (jsonb_typeof(signal) = 'object'),
  assistance jsonb not null check (jsonb_typeof(assistance) = 'object'),
  log jsonb not null check (jsonb_typeof(log) = 'array'),
  availability text not null check (availability in ('recorded', 'missing', 'technical_failure', 'content_unavailable')),
  review_requested jsonb check (jsonb_typeof(review_requested) = 'object'),
  status text not null check (status in ('open', 'submitted', 'evaluating', 'evaluated', 'needs_review', 'not_assessed')),
  claimed_at timestamp with time zone,
  -- Not a foreign key: evaluations reference responses, and one of them is the current one.
  current_evaluation_id uuid,
  created_at timestamp with time zone not null,
  submitted_at timestamp with time zone,
  seq bigint generated always as identity
);

create table public.eu_evaluations (
  id uuid primary key,
  response_id uuid not null references public.eu_responses(id) on delete cascade,
  student_id uuid not null references auth.users(id) on delete cascade,
  run integer not null check (run >= 1),
  input_hash text not null,
  versions jsonb not null check (jsonb_typeof(versions) = 'object'),
  audio jsonb not null check (jsonb_typeof(audio) = 'object'),
  transcript jsonb not null check (jsonb_typeof(transcript) = 'array'),
  coverage jsonb check (jsonb_typeof(coverage) = 'object'),
  criteria jsonb check (jsonb_typeof(criteria) = 'object'),
  proposed_zero jsonb not null check (jsonb_typeof(proposed_zero) = 'array'),
  second_pass jsonb check (jsonb_typeof(second_pass) = 'object'),
  score jsonb not null check (jsonb_typeof(score) = 'object'),
  review_flags jsonb not null check (jsonb_typeof(review_flags) = 'array'),
  created_at timestamp with time zone not null,
  seq bigint generated always as identity
);

create table public.eu_feedback (
  id uuid primary key,
  response_id uuid not null references public.eu_responses(id) on delete cascade,
  evaluation_id uuid not null references public.eu_evaluations(id) on delete cascade,
  session_id uuid not null references public.eu_sessions(id) on delete cascade,
  student_id uuid not null references auth.users(id) on delete cascade,
  language text not null check (language in ('he', 'en')),
  strengths jsonb not null check (jsonb_typeof(strengths) = 'array'),
  focuses jsonb not null check (jsonb_typeof(focuses) = 'array'),
  example jsonb check (jsonb_typeof(example) = 'object'),
  next_action jsonb not null check (jsonb_typeof(next_action) = 'object'),
  versions jsonb not null check (jsonb_typeof(versions) = 'object'),
  created_at timestamp with time zone not null,
  seq bigint generated always as identity
);

create table public.eu_reviews (
  id uuid primary key,
  response_id uuid not null references public.eu_responses(id) on delete cascade,
  evaluation_id uuid not null references public.eu_evaluations(id) on delete cascade,
  student_id uuid not null references auth.users(id) on delete cascade,
  -- Not a foreign key: a teacher's account can go without taking a student's history with it.
  reviewer_id uuid not null,
  decision text not null check (decision in ('approved', 'adjusted', 'assessed', 'returned')),
  criteria jsonb check (jsonb_typeof(criteria) = 'object'),
  facts jsonb check (jsonb_typeof(facts) = 'object'),
  score jsonb check (jsonb_typeof(score) = 'object'),
  reason text,
  created_at timestamp with time zone not null,
  seq bigint generated always as identity
);

-- The bounds of SCHOOL_ASSESSMENT_RULES (usecases/teacher-classes.ts), so that both stores refuse the same rows.
create table public.eu_school_assessments (
  id uuid primary key,
  session_id uuid not null references public.eu_sessions(id) on delete cascade,
  student_id uuid not null references auth.users(id) on delete cascade,
  teacher_id uuid not null,
  title text not null check (char_length(title) between 1 and 120),
  score double precision not null,
  max_score double precision not null check (max_score between 1 and 1000),
  comment text check (comment is null or char_length(comment) between 1 and 1000),
  created_at timestamp with time zone not null,
  seq bigint generated always as identity,
  check (score between 0 and max_score)
);

-- ------------------------------------------------------------------
-- Learning memory (never read by the evaluator)
-- ------------------------------------------------------------------

create table public.eu_skill_evidence (
  id uuid primary key,
  student_id uuid not null references auth.users(id) on delete cascade,
  skill text not null,
  session_id uuid not null references public.eu_sessions(id) on delete cascade,
  response_id uuid references public.eu_responses(id) on delete cascade,
  level double precision not null,
  weight double precision not null,
  basis jsonb not null check (jsonb_typeof(basis) = 'object'),
  created_at timestamp with time zone not null,
  seq bigint generated always as identity
);

create table public.eu_learning_profiles (
  student_id uuid primary key references auth.users(id) on delete cascade,
  skills jsonb not null check (jsonb_typeof(skills) = 'object'),
  goal jsonb check (jsonb_typeof(goal) = 'object'),
  updated_at timestamp with time zone not null,
  seq bigint generated always as identity
);

-- ------------------------------------------------------------------
-- Audit and measurements
-- ------------------------------------------------------------------

-- No foreign keys: audit rows stay when the people in them go, and they hold no content.
create table public.eu_audit_log (
  id uuid primary key,
  at timestamp with time zone not null,
  actor_id uuid,
  actor_role text not null check (actor_role in ('student', 'teacher', 'content_admin', 'eu_admin', 'system')),
  action text not null check (action in ('recording.access', 'review.decide', 'school_assessment.create', 'class.create', 'class.member_add', 'class.member_remove', 'accommodation.set', 'content.review', 'content.publish', 'content.disable', 'project.delete', 'data.delete', 'consent.record', 'consent.withdraw', 'content.install', 'evaluation.rerun', 'review.request', 'class.update', 'class.code_reset', 'content.save', 'content.playback', 'voice.grant', 'content.analyze', 'voice.record')),
  target_type text not null,
  target_id text,
  details jsonb not null check (jsonb_typeof(details) = 'object'),
  seq bigint generated always as identity
);

create table public.eu_voice_metrics (
  id uuid primary key,
  session_id uuid not null references public.eu_sessions(id) on delete cascade,
  student_id uuid not null references auth.users(id) on delete cascade,
  metric text not null check (metric in ('connect_ms', 'first_audio_ms', 'response_start_ms', 'reconnects')),
  -- The bounds of VOICE_METRIC_RULES (usecases/student-voice.ts): milliseconds up to two minutes, at most 100 reconnects.
  value double precision not null check (value >= 0 and value <= 120000),
  at timestamp with time zone not null,
  seq bigint generated always as identity,
  check (metric <> 'reconnects' or value <= 100)
);

-- ------------------------------------------------------------------
-- Lines recorded in advance (the recorded voice of a simulation)
-- ------------------------------------------------------------------

-- The sound of one recorded line, apart from its row so that asking whether
-- a line is recorded never loads the sound. It is written first: a row of
-- eu_readings always has its sound.
create table public.eu_reading_audio (
  id uuid primary key,
  -- One clip, base64. A clip is at most 2 MiB (SPEECH_READING.maxClipBytes in voice/reading-provider.ts).
  audio text not null check (length(audio) between 1 and 2796204),
  seq bigint generated always as identity
);

-- One line recorded in Aria's voice (voice/recorded.ts). It holds no words:
-- a line is found by a hash of its text. It names nobody and no student owns it.
create table public.eu_readings (
  id uuid primary key references public.eu_reading_audio(id) on delete cascade,
  voice text not null,
  line_hash text not null,
  chars integer not null check (chars between 1 and 1000),
  mime text not null,
  bytes integer not null check (bytes between 1 and 2097152),
  source text not null,
  created_at timestamp with time zone not null,
  seq bigint generated always as identity
);

-- ------------------------------------------------------------------
-- Uniqueness: each one is a rule of the use cases
-- ------------------------------------------------------------------

-- A content key is unique per content version.
create unique index eu_question_sets_key_version on public.eu_question_sets (key, content_version);
create unique index eu_videos_key_version on public.eu_videos (key, content_version);
-- Attempts of one answer count up; two "begin"s at once cannot make two of the same.
create unique index eu_responses_slot_attempt on public.eu_responses (session_id, response_key, attempt);
-- Evaluation runs of one response count up.
create unique index eu_evaluations_response_run on public.eu_evaluations (response_id, run);
-- One feedback per evaluation.
create unique index eu_feedback_evaluation on public.eu_feedback (evaluation_id);
-- One active membership per class and student (leaving and rejoining reuses the row).
create unique index eu_class_members_active on public.eu_class_members (class_id, student_id) where status = 'active';
-- A join code and a guardian link are looked up by their hash.
create unique index eu_classes_join_code on public.eu_classes (join_code_hash) where join_code_hash is not null;
create unique index eu_guardian_links_token on public.eu_guardian_links (token_hash);
-- A line is recorded once in each recorded voice.
create unique index eu_readings_voice_line on public.eu_readings (voice, line_hash);

-- ------------------------------------------------------------------
-- Lookups (every foreign key has an index)
-- ------------------------------------------------------------------

create index eu_classes_teacher on public.eu_classes (teacher_id);
create index eu_classes_institution on public.eu_classes (institution_id);
create index eu_class_members_class on public.eu_class_members (class_id);
create index eu_class_members_student on public.eu_class_members (student_id);
create index eu_consents_student on public.eu_consents (student_id, scope, created_at);
create index eu_guardian_links_student on public.eu_guardian_links (student_id);
-- One project per student: Part B is about her own project.
create unique index eu_projects_student on public.eu_projects (student_id);
create index eu_question_sets_video on public.eu_question_sets (video_id);
create index eu_question_sets_part on public.eu_question_sets (part, publication_status);
create index eu_sessions_student on public.eu_sessions (student_id, status);
create index eu_responses_student on public.eu_responses (student_id);
create index eu_responses_question_set on public.eu_responses (question_set_id);
create index eu_responses_waiting on public.eu_responses (status) where status in ('submitted', 'evaluating');
create index eu_evaluations_student on public.eu_evaluations (student_id);
create index eu_feedback_response on public.eu_feedback (response_id);
create index eu_feedback_session on public.eu_feedback (session_id);
create index eu_feedback_student on public.eu_feedback (student_id);
create index eu_reviews_response on public.eu_reviews (response_id);
create index eu_reviews_evaluation on public.eu_reviews (evaluation_id);
create index eu_reviews_student on public.eu_reviews (student_id);
create index eu_school_assessments_session on public.eu_school_assessments (session_id);
create index eu_school_assessments_student on public.eu_school_assessments (student_id);
create index eu_skill_evidence_student on public.eu_skill_evidence (student_id, skill);
create index eu_skill_evidence_session on public.eu_skill_evidence (session_id);
create index eu_skill_evidence_response on public.eu_skill_evidence (response_id);
create index eu_audit_log_target on public.eu_audit_log (target_type, target_id);
create index eu_audit_log_at on public.eu_audit_log (at);
create index eu_voice_metrics_session on public.eu_voice_metrics (session_id);
create index eu_voice_metrics_student on public.eu_voice_metrics (student_id);

-- ------------------------------------------------------------------
-- Access: row level security on, no policies, no client privileges
-- ------------------------------------------------------------------

do $$
declare
  v_table text;
  v_sequence text;
begin
  foreach v_table in array array[
    'eu_students', 'eu_classes', 'eu_class_members', 'eu_staff', 'eu_consents', 'eu_guardian_links',
    'eu_projects', 'eu_videos', 'eu_question_sets', 'eu_sessions', 'eu_responses', 'eu_evaluations',
    'eu_feedback', 'eu_reviews', 'eu_school_assessments', 'eu_skill_evidence', 'eu_learning_profiles',
    'eu_audit_log', 'eu_voice_metrics', 'eu_reading_audio', 'eu_readings'
  ] loop
    execute format('alter table public.%I enable row level security', v_table);
    execute format('revoke all on table public.%I from anon, authenticated', v_table);
    v_sequence := pg_get_serial_sequence(format('public.%I', v_table), 'seq');
    execute format('revoke all on sequence %s from anon, authenticated', v_sequence);
  end loop;

  foreach v_table in array array['eu_evaluations', 'eu_reviews', 'eu_consents', 'eu_skill_evidence', 'eu_voice_metrics', 'eu_audit_log'] loop
    execute format('revoke update, delete, truncate on table public.%I from service_role', v_table);
  end loop;
end;
$$;

-- ------------------------------------------------------------------
-- Erasure on request
-- ------------------------------------------------------------------

-- Deletes the student's rows in the named tables, children before parents
-- (so that each table's own rows are counted, not taken by a cascade), and
-- returns how many rows went. Append-only tables included: this is the one
-- way their rows are deleted, short of deleting the account. The caller
-- removes the files. The audit log is not a student table and stays.
create or replace function public.eu_purge_student(p_student uuid, p_tables text[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_known constant text[] := array[
    'eu_voice_metrics', 'eu_skill_evidence', 'eu_school_assessments', 'eu_reviews', 'eu_feedback',
    'eu_evaluations', 'eu_responses', 'eu_sessions', 'eu_learning_profiles', 'eu_projects',
    'eu_guardian_links', 'eu_consents', 'eu_class_members', 'eu_students'
  ];
  v_table text;
  v_count integer;
  v_total integer := 0;
begin
  if p_student is null then
    raise exception 'eu_purge_student: no student' using errcode = '22004';
  end if;
  foreach v_table in array coalesce(p_tables, array[]::text[]) loop
    if not (v_table = any (v_known)) then
      raise exception 'eu_purge_student: % holds no student data', v_table using errcode = '22023';
    end if;
  end loop;

  if 'eu_voice_metrics' = any (p_tables) then
    delete from public.eu_voice_metrics where student_id = p_student;
    get diagnostics v_count = row_count; v_total := v_total + v_count;
  end if;
  if 'eu_skill_evidence' = any (p_tables) then
    delete from public.eu_skill_evidence where student_id = p_student;
    get diagnostics v_count = row_count; v_total := v_total + v_count;
  end if;
  if 'eu_school_assessments' = any (p_tables) then
    delete from public.eu_school_assessments where student_id = p_student;
    get diagnostics v_count = row_count; v_total := v_total + v_count;
  end if;
  if 'eu_reviews' = any (p_tables) then
    delete from public.eu_reviews where student_id = p_student;
    get diagnostics v_count = row_count; v_total := v_total + v_count;
  end if;
  if 'eu_feedback' = any (p_tables) then
    delete from public.eu_feedback where student_id = p_student;
    get diagnostics v_count = row_count; v_total := v_total + v_count;
  end if;
  if 'eu_evaluations' = any (p_tables) then
    delete from public.eu_evaluations where student_id = p_student;
    get diagnostics v_count = row_count; v_total := v_total + v_count;
  end if;
  if 'eu_responses' = any (p_tables) then
    delete from public.eu_responses where student_id = p_student;
    get diagnostics v_count = row_count; v_total := v_total + v_count;
  end if;
  if 'eu_sessions' = any (p_tables) then
    delete from public.eu_sessions where student_id = p_student;
    get diagnostics v_count = row_count; v_total := v_total + v_count;
  end if;
  if 'eu_learning_profiles' = any (p_tables) then
    delete from public.eu_learning_profiles where student_id = p_student;
    get diagnostics v_count = row_count; v_total := v_total + v_count;
  end if;
  if 'eu_projects' = any (p_tables) then
    delete from public.eu_projects where student_id = p_student;
    get diagnostics v_count = row_count; v_total := v_total + v_count;
  end if;
  if 'eu_guardian_links' = any (p_tables) then
    delete from public.eu_guardian_links where student_id = p_student;
    get diagnostics v_count = row_count; v_total := v_total + v_count;
  end if;
  if 'eu_consents' = any (p_tables) then
    delete from public.eu_consents where student_id = p_student;
    get diagnostics v_count = row_count; v_total := v_total + v_count;
  end if;
  if 'eu_class_members' = any (p_tables) then
    delete from public.eu_class_members where student_id = p_student;
    get diagnostics v_count = row_count; v_total := v_total + v_count;
  end if;
  if 'eu_students' = any (p_tables) then
    delete from public.eu_students where user_id = p_student;
    get diagnostics v_count = row_count; v_total := v_total + v_count;
  end if;
  return v_total;
end;
$$;

revoke all on function public.eu_purge_student(uuid, text[]) from public, anon, authenticated;
grant execute on function public.eu_purge_student(uuid, text[]) to service_role;

-- ------------------------------------------------------------------
-- Storage: recordings and project documents, private
-- ------------------------------------------------------------------

-- No policies on storage.objects for these buckets: files are read and
-- written only through short-lived signed URLs that the server issues
-- after its own checks. The limits match EU_LIMITS in `services.ts`.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('eu-recordings', 'eu-recordings', false, 16777216, array['audio/wav', 'audio/x-wav', 'audio/wave']),
  ('eu-documents', 'eu-documents', false, 12582912, array[
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'text/plain'
  ])
on conflict (id) do nothing;
