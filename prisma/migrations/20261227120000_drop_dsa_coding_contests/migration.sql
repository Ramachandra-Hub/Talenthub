-- Remove DSA coding contest storage. The coding question bank stays for the hard open-link exam.

ALTER TABLE IF EXISTS "dsa_code_submissions" DROP CONSTRAINT IF EXISTS "dsa_code_submissions_contest_id_fkey";
ALTER TABLE IF EXISTS "dsa_code_submissions" DROP CONSTRAINT IF EXISTS "dsa_code_submissions_contest_attempt_id_fkey";

DROP INDEX IF EXISTS "dsa_code_submissions_contest_attempt_id_problem_id_created_at_idx";
DROP INDEX IF EXISTS "dsa_code_submissions_contest_id_created_at_idx";

DELETE FROM "dsa_code_submissions"
WHERE "contest_id" IS NOT NULL OR "contest_attempt_id" IS NOT NULL;

ALTER TABLE IF EXISTS "dsa_code_submissions" DROP COLUMN IF EXISTS "contest_id";
ALTER TABLE IF EXISTS "dsa_code_submissions" DROP COLUMN IF EXISTS "contest_attempt_id";

DROP TABLE IF EXISTS "dsa_coding_contest_attempts" CASCADE;
DROP TABLE IF EXISTS "dsa_coding_contest_problems" CASCADE;
DROP TABLE IF EXISTS "dsa_coding_contests" CASCADE;
