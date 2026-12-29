-- TalentHub on-prem application permissions for student login, dashboard,
-- roster-assigned examinations, attempts, results, profile, and admin operation.
-- Apply separately through an authorized database administrator.
-- Never execute automatically during application startup.
-- Does not create, drop, or delete tables or records.
-- Grants only the privileges the application role needs. Optional tables are
-- skipped when they are not present, so a missing optional module cannot abort
-- the rest of the grant set.
--
-- Least privilege:
--   * no SUPERUSER, CREATEDB, CREATEROLE, or schema CREATE
--   * no TRUNCATE, REFERENCES, or TRIGGER
--   * DELETE only where the running application removes rows
--   * optional DSA tables are granted when present; dashboard load does not
--     require those grants

BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

DO $$
BEGIN
  IF current_database() <> 'talenthub' THEN
    RAISE EXCEPTION 'Incorrect database';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_roles
    WHERE rolname = 'talenthub_app'
    AND NOT rolsuper
    AND NOT rolcreatedb
    AND NOT rolcreaterole
  ) THEN
    RAISE EXCEPTION 'Application role verification failed';
  END IF;

  IF has_schema_privilege('talenthub_app', 'public', 'CREATE') THEN
    RAISE EXCEPTION 'Unexpected schema creation privilege';
  END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO talenthub_app;

CREATE OR REPLACE FUNCTION pg_temp.grant_if_exists(target regclass, privileges text)
RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
  IF target IS NULL THEN
    RETURN;
  END IF;
  EXECUTE format('GRANT %s ON TABLE %s TO talenthub_app', privileges, target);
END
$$;

-- Sign-in, profile, and session lock.
SELECT pg_temp.grant_if_exists(to_regclass('public.users'), 'SELECT, INSERT, UPDATE, DELETE');
SELECT pg_temp.grant_if_exists(to_regclass('public.admin_users'), 'SELECT');
SELECT pg_temp.grant_if_exists(to_regclass('public.student_active_sessions'), 'SELECT, INSERT, UPDATE, DELETE');
SELECT pg_temp.grant_if_exists(to_regclass('public.accounts'), 'SELECT, INSERT, UPDATE, DELETE');
SELECT pg_temp.grant_if_exists(to_regclass('public.sessions'), 'SELECT, INSERT, UPDATE, DELETE');
SELECT pg_temp.grant_if_exists(to_regclass('public.verification_tokens'), 'SELECT, INSERT, UPDATE, DELETE');

-- Roster-assigned examinations and paper content.
SELECT pg_temp.grant_if_exists(to_regclass('public.exam_slot_roster_entries'), 'SELECT, INSERT, UPDATE, DELETE');
SELECT pg_temp.grant_if_exists(to_regclass('public.exam_student_roster'), 'SELECT, INSERT, UPDATE, DELETE');
SELECT pg_temp.grant_if_exists(to_regclass('public.exam_schedules'), 'SELECT, INSERT, UPDATE, DELETE');
SELECT pg_temp.grant_if_exists(to_regclass('public.faculty_exam_requests'), 'SELECT, INSERT, UPDATE, DELETE');
SELECT pg_temp.grant_if_exists(to_regclass('public.evalora_module_schedules'), 'SELECT, INSERT, UPDATE, DELETE');
SELECT pg_temp.grant_if_exists(to_regclass('public.exam_open_link_entries'), 'SELECT, INSERT, UPDATE, DELETE');
SELECT pg_temp.grant_if_exists(to_regclass('public.exams'), 'SELECT, INSERT, UPDATE, DELETE');
SELECT pg_temp.grant_if_exists(to_regclass('public.exam_subjects'), 'SELECT, INSERT, UPDATE, DELETE');
SELECT pg_temp.grant_if_exists(to_regclass('public.subjects'), 'SELECT, INSERT, UPDATE');
SELECT pg_temp.grant_if_exists(to_regclass('public.tests'), 'SELECT, INSERT, UPDATE, DELETE');
SELECT pg_temp.grant_if_exists(to_regclass('public.test_categories'), 'SELECT, INSERT, UPDATE');
SELECT pg_temp.grant_if_exists(to_regclass('public.test_questions'), 'SELECT, INSERT, UPDATE, DELETE');
SELECT pg_temp.grant_if_exists(to_regclass('public.test_sections'), 'SELECT, INSERT, UPDATE, DELETE');
SELECT pg_temp.grant_if_exists(to_regclass('public.questions'), 'SELECT, INSERT, UPDATE, DELETE');
SELECT pg_temp.grant_if_exists(to_regclass('public.question_tags'), 'SELECT, INSERT, UPDATE');
SELECT pg_temp.grant_if_exists(to_regclass('public.question_tag_links'), 'SELECT, INSERT, UPDATE, DELETE');
SELECT pg_temp.grant_if_exists(to_regclass('public.exam_builder_draws'), 'SELECT, INSERT, UPDATE, DELETE');
SELECT pg_temp.grant_if_exists(to_regclass('public.department_groups'), 'SELECT, INSERT, UPDATE, DELETE');
SELECT pg_temp.grant_if_exists(to_regclass('public.department_group_members'), 'SELECT, INSERT, UPDATE, DELETE');
SELECT pg_temp.grant_if_exists(to_regclass('public.rmset_papers'), 'SELECT, INSERT, UPDATE');
SELECT pg_temp.grant_if_exists(to_regclass('public.faculty_profiles'), 'SELECT, INSERT, UPDATE');
SELECT pg_temp.grant_if_exists(to_regclass('public.blog_posts'), 'SELECT, INSERT, UPDATE, DELETE');

-- Attempts, answers, coding submissions, results, and proctoring.
SELECT pg_temp.grant_if_exists(to_regclass('public.test_attempts'), 'SELECT, INSERT, UPDATE, DELETE');
SELECT pg_temp.grant_if_exists(to_regclass('public.student_dashboard_stats'), 'SELECT, INSERT, UPDATE, DELETE');
SELECT pg_temp.grant_if_exists(to_regclass('public.exam_violations'), 'SELECT, INSERT, UPDATE, DELETE');
SELECT pg_temp.grant_if_exists(to_regclass('public.coding_submissions'), 'SELECT, INSERT, UPDATE, DELETE');
SELECT pg_temp.grant_if_exists(to_regclass('public.dsa_hard_open_attempts'), 'SELECT, INSERT, UPDATE');

-- Optional DSA practice. Dashboard and assigned examinations do not require these.
SELECT pg_temp.grant_if_exists(to_regclass('public.dsa_roster'), 'SELECT');
SELECT pg_temp.grant_if_exists(to_regclass('public.dsa_programs'), 'SELECT');
SELECT pg_temp.grant_if_exists(to_regclass('public.dsa_levels'), 'SELECT');
SELECT pg_temp.grant_if_exists(to_regclass('public.dsa_weeks'), 'SELECT');
SELECT pg_temp.grant_if_exists(to_regclass('public.dsa_days'), 'SELECT');
SELECT pg_temp.grant_if_exists(to_regclass('public.dsa_topics'), 'SELECT');
SELECT pg_temp.grant_if_exists(to_regclass('public.dsa_problems'), 'SELECT');
SELECT pg_temp.grant_if_exists(to_regclass('public.dsa_mcqs'), 'SELECT');
SELECT pg_temp.grant_if_exists(to_regclass('public.dsa_journey_missions'), 'SELECT');
SELECT pg_temp.grant_if_exists(to_regclass('public.dsa_enrollments'), 'SELECT, INSERT, UPDATE');
SELECT pg_temp.grant_if_exists(to_regclass('public.dsa_week_attempts'), 'SELECT, INSERT, UPDATE');
SELECT pg_temp.grant_if_exists(to_regclass('public.dsa_day_progress'), 'SELECT, INSERT, UPDATE');
SELECT pg_temp.grant_if_exists(to_regclass('public.dsa_day_assignments'), 'SELECT, INSERT, UPDATE');
SELECT pg_temp.grant_if_exists(to_regclass('public.dsa_code_submissions'), 'SELECT, INSERT, UPDATE');
SELECT pg_temp.grant_if_exists(to_regclass('public.dsa_mcq_attempts'), 'SELECT, INSERT, UPDATE');
SELECT pg_temp.grant_if_exists(to_regclass('public.dsa_qualifications'), 'SELECT, INSERT, UPDATE');
SELECT pg_temp.grant_if_exists(to_regclass('public.dsa_audit_events'), 'SELECT, INSERT');

DO $$
DECLARE
  seq text;
BEGIN
  FOR seq IN
    SELECT quote_ident(n.nspname) || '.' || quote_ident(c.relname)
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind = 'S'
  LOOP
    EXECUTE format('GRANT USAGE, SELECT, UPDATE ON SEQUENCE %s TO talenthub_app', seq);
  END LOOP;
END
$$;

DO $$
BEGIN
  IF to_regclass('public._prisma_migrations') IS NOT NULL THEN
    REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public._prisma_migrations FROM talenthub_app;
  END IF;

  IF has_schema_privilege('talenthub_app', 'public', 'CREATE') THEN
    RAISE EXCEPTION 'Unexpected schema creation privilege';
  END IF;
END
$$;

COMMIT;
