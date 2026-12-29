-- TalentHub on-prem examination permissions.
-- Apply separately through an authorized database administrator.
-- Never execute automatically during application startup.
-- Requires the baseline application privileges.

BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

DO $$
BEGIN
  IF current_database() <> 'talenthub' THEN
    RAISE EXCEPTION 'Incorrect database';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_roles
    WHERE rolname='talenthub_app'
    AND NOT rolsuper
    AND NOT rolcreatedb
    AND NOT rolcreaterole
  ) THEN
    RAISE EXCEPTION 'Application role verification failed';
  END IF;

  IF has_schema_privilege(
    'talenthub_app','public','CREATE'
  ) THEN
    RAISE EXCEPTION 'Unexpected schema creation privilege';
  END IF;
END
$$;

GRANT INSERT, UPDATE
ON public.exams
TO talenthub_app;

GRANT INSERT
ON public.exam_schedules,
   public.exam_subjects,
   public.exam_student_roster,
   public.exam_slot_roster_entries
TO talenthub_app;

GRANT INSERT, UPDATE
ON public.exam_open_link_entries,
   public.tests,
   public.test_categories,
   public.test_questions,
   public.faculty_exam_requests
TO talenthub_app;

GRANT INSERT
ON public.subjects,
   public.dsa_code_submissions
TO talenthub_app;

GRANT UPDATE
ON public.evalora_module_schedules,
   public.exam_violations
TO talenthub_app;

COMMIT;
