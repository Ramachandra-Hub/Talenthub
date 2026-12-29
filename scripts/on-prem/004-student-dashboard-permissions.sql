-- TalentHub on-prem student dashboard and examination permissions.
-- Apply separately through an authorized database administrator.
-- Never execute automatically during application startup.
-- Does not create, drop, or delete tables or records.
--
-- Least privilege for student sign-in, roster lookup, assigned examinations,
-- attempts, results, profile, and optional DSA practice. The student dashboard
-- must still load when optional DSA tables are unavailable.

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

-- Sign-in, profile, and session lock.
GRANT SELECT, INSERT, UPDATE ON public.users TO talenthub_app;
GRANT SELECT ON public.admin_users TO talenthub_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.student_active_sessions TO talenthub_app;

-- Roster-assigned examinations. Read-only for students after faculty upload.
GRANT SELECT ON public.exam_slot_roster_entries TO talenthub_app;
GRANT SELECT ON public.exam_student_roster TO talenthub_app;
GRANT SELECT ON public.exam_schedules TO talenthub_app;
GRANT SELECT ON public.faculty_exam_requests TO talenthub_app;
GRANT SELECT ON public.evalora_module_schedules TO talenthub_app;
GRANT SELECT ON public.exam_open_link_entries TO talenthub_app;
GRANT SELECT ON public.exams TO talenthub_app;
GRANT SELECT ON public.exam_subjects TO talenthub_app;
GRANT SELECT ON public.subjects TO talenthub_app;
GRANT SELECT ON public.tests TO talenthub_app;
GRANT SELECT ON public.test_categories TO talenthub_app;
GRANT SELECT ON public.test_questions TO talenthub_app;
GRANT SELECT ON public.test_sections TO talenthub_app;
GRANT SELECT ON public.questions TO talenthub_app;

-- Attempts, answers, coding submissions, results, and proctoring.
GRANT SELECT, INSERT, UPDATE ON public.test_attempts TO talenthub_app;
GRANT SELECT, INSERT, UPDATE ON public.student_dashboard_stats TO talenthub_app;
GRANT SELECT, INSERT, UPDATE ON public.exam_violations TO talenthub_app;
GRANT SELECT, INSERT, UPDATE ON public.coding_submissions TO talenthub_app;

-- Optional DSA practice. Dashboard load does not require these grants.
GRANT SELECT ON public.dsa_roster TO talenthub_app;
GRANT SELECT ON public.dsa_programs TO talenthub_app;
GRANT SELECT ON public.dsa_levels TO talenthub_app;
GRANT SELECT ON public.dsa_weeks TO talenthub_app;
GRANT SELECT ON public.dsa_days TO talenthub_app;
GRANT SELECT ON public.dsa_topics TO talenthub_app;
GRANT SELECT ON public.dsa_problems TO talenthub_app;
GRANT SELECT ON public.dsa_mcqs TO talenthub_app;
GRANT SELECT ON public.dsa_journey_missions TO talenthub_app;
GRANT SELECT, INSERT, UPDATE ON public.dsa_enrollments TO talenthub_app;
GRANT SELECT, INSERT, UPDATE ON public.dsa_week_attempts TO talenthub_app;
GRANT SELECT, INSERT, UPDATE ON public.dsa_day_progress TO talenthub_app;
GRANT SELECT, INSERT, UPDATE ON public.dsa_day_assignments TO talenthub_app;
GRANT SELECT, INSERT, UPDATE ON public.dsa_code_submissions TO talenthub_app;
GRANT SELECT, INSERT, UPDATE ON public.dsa_mcq_attempts TO talenthub_app;
GRANT SELECT, INSERT, UPDATE ON public.dsa_qualifications TO talenthub_app;
GRANT SELECT, INSERT ON public.dsa_audit_events TO talenthub_app;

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

COMMIT;
