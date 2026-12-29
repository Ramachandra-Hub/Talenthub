-- TalentHub on-prem application data permissions.
-- Apply separately through an authorized database administrator.
-- Never execute automatically during application startup.
--
-- Gives the application role read/write access to every table in public
-- (student accounts, sessions, exam attempts, answers, results) without any
-- schema-changing privilege. Fixes "permission denied for table users" on
-- student sign-in and the same error on other tables during exams.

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

  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'talenthub_migrator') THEN
    RAISE EXCEPTION 'Migration role talenthub_migrator not found';
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'talenthub')
     AND NOT pg_has_role('talenthub', 'talenthub_app', 'MEMBER') THEN
    RAISE EXCEPTION
      'Login role talenthub is not a member of talenthub_app. Run: GRANT talenthub_app TO talenthub;';
  END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO talenthub_app;

GRANT SELECT, INSERT, UPDATE, DELETE
ON ALL TABLES IN SCHEMA public
TO talenthub_app;

GRANT USAGE, SELECT, UPDATE
ON ALL SEQUENCES IN SCHEMA public
TO talenthub_app;

ALTER DEFAULT PRIVILEGES FOR ROLE talenthub_migrator IN SCHEMA public
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO talenthub_app;

ALTER DEFAULT PRIVILEGES FOR ROLE talenthub_migrator IN SCHEMA public
GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO talenthub_app;

DO $$
BEGIN
  IF to_regclass('public._prisma_migrations') IS NOT NULL THEN
    REVOKE INSERT, UPDATE, DELETE ON public._prisma_migrations FROM talenthub_app;
  END IF;

  IF has_schema_privilege('talenthub_app', 'public', 'CREATE') THEN
    RAISE EXCEPTION 'Unexpected schema creation privilege';
  END IF;
END
$$;

COMMIT;
