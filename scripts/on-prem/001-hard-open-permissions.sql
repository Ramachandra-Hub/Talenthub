-- TalentHub on-prem PostgreSQL provisioning.
-- Run separately using an authorized database administrator.
-- Never execute automatically during application startup.

BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

SET LOCAL ROLE talenthub_migrator;

CREATE TABLE IF NOT EXISTS public.dsa_hard_open_attempts (
  id UUID PRIMARY KEY,
  exam_id UUID NOT NULL,
  user_id UUID NOT NULL,
  problem_ids_json JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'in_progress',
  total_score INTEGER NOT NULL DEFAULT 0,
  max_score INTEGER NOT NULL DEFAULT 100,
  solved_count INTEGER NOT NULL DEFAULT 0,
  results_json JSONB,
  scorecard_json JSONB,
  started_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  submitted_at TIMESTAMP(3),
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS
  dsa_hard_open_attempts_exam_user_uidx
ON public.dsa_hard_open_attempts (exam_id, user_id);

RESET ROLE;

GRANT SELECT, INSERT, UPDATE
ON public.dsa_hard_open_attempts
TO talenthub_app;

GRANT UPDATE (name)
ON public.question_tags
TO talenthub_app;

GRANT SELECT, INSERT, UPDATE
ON public.rmset_papers
TO talenthub_app;

COMMIT;
