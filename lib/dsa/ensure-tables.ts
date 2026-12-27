import { prisma } from '@/lib/prisma';

let tablesReady = false;

async function dsaTableExists(tableName: string): Promise<boolean> {
  const rows = await prisma.$queryRaw<Array<{ exists: boolean | string | number }>>`
    SELECT EXISTS (
      SELECT 1
      FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_name = ${tableName}
    ) AS exists
  `;
  const value = rows[0]?.exists;
  return value === true || value === 't' || value === 1 || value === 'true';
}

async function dsaProgramsTableExists(): Promise<boolean> {
  return dsaTableExists('dsa_programs');
}

/** Idempotent: create journey mapping table on databases that predate Phase 1. */
export async function ensureDsaJourneyMissionsTable(): Promise<void> {
  if (await dsaTableExists('dsa_journey_missions')) return;

  await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "dsa_journey_missions" (
    "id" UUID NOT NULL,
    "mission_key" TEXT NOT NULL,
    "topic_key" TEXT NOT NULL,
    "day_id" UUID NOT NULL,
    "focus_problem_slug" TEXT,
    "sort_order" INTEGER NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "dsa_journey_missions_pkey" PRIMARY KEY ("id")
  )`);
  await prisma.$executeRawUnsafe(
    `CREATE UNIQUE INDEX IF NOT EXISTS "dsa_journey_missions_mission_key_key" ON "dsa_journey_missions"("mission_key")`,
  );
  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS "dsa_journey_missions_topic_key_idx" ON "dsa_journey_missions"("topic_key")`,
  );
  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS "dsa_journey_missions_day_id_idx" ON "dsa_journey_missions"("day_id")`,
  );
  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS "dsa_journey_missions_is_active_idx" ON "dsa_journey_missions"("is_active")`,
  );
  await addFk(
    `ALTER TABLE "dsa_journey_missions" ADD CONSTRAINT "dsa_journey_missions_day_id_fkey" FOREIGN KEY ("day_id") REFERENCES "dsa_days"("id") ON DELETE CASCADE ON UPDATE CASCADE`,
  );
}

const STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS "dsa_programs" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "days_per_week" INTEGER NOT NULL DEFAULT 5,
    "config_json" JSONB NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "dsa_programs_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "dsa_programs_slug_key" ON "dsa_programs"("slug")`,
  `CREATE TABLE IF NOT EXISTS "dsa_levels" (
    "id" UUID NOT NULL,
    "program_id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "dsa_levels_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "dsa_levels_program_id_slug_key" ON "dsa_levels"("program_id", "slug")`,
  `CREATE TABLE IF NOT EXISTS "dsa_weeks" (
    "id" UUID NOT NULL,
    "level_id" UUID NOT NULL,
    "week_number" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "topic_slug" TEXT NOT NULL,
    "topic_name" TEXT NOT NULL,
    "is_revision" BOOLEAN NOT NULL DEFAULT false,
    "sort_order" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "dsa_weeks_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "dsa_weeks_level_id_week_number_key" ON "dsa_weeks"("level_id", "week_number")`,
  `CREATE TABLE IF NOT EXISTS "dsa_days" (
    "id" UUID NOT NULL,
    "week_id" UUID NOT NULL,
    "day_number" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "dsa_days_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "dsa_days_week_id_day_number_key" ON "dsa_days"("week_id", "day_number")`,
  `CREATE TABLE IF NOT EXISTS "dsa_topics" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "parent_slug" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "dsa_topics_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "dsa_topics_slug_key" ON "dsa_topics"("slug")`,
  `CREATE TABLE IF NOT EXISTS "dsa_problems" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "statement" TEXT NOT NULL,
    "constraints" TEXT,
    "input_format" TEXT NOT NULL,
    "output_format" TEXT NOT NULL,
    "examples_json" JSONB NOT NULL,
    "topic_id" UUID NOT NULL,
    "concept_slug" TEXT NOT NULL,
    "difficulty" TEXT NOT NULL,
    "expected_complexity" TEXT,
    "hints_json" JSONB NOT NULL DEFAULT '[]',
    "explanation" TEXT,
    "starter_code_json" JSONB NOT NULL,
    "test_cases_json" JSONB NOT NULL,
    "languages_json" JSONB NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "dsa_problems_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "dsa_problems_slug_key" ON "dsa_problems"("slug")`,
  `CREATE TABLE IF NOT EXISTS "dsa_mcqs" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "topic_id" UUID NOT NULL,
    "concept_slug" TEXT NOT NULL,
    "problem_slug" TEXT,
    "question_text" TEXT NOT NULL,
    "option_a" TEXT NOT NULL,
    "option_b" TEXT NOT NULL,
    "option_c" TEXT NOT NULL,
    "option_d" TEXT NOT NULL,
    "correct_answer" TEXT NOT NULL,
    "explanation" TEXT,
    "difficulty" TEXT NOT NULL DEFAULT 'medium',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "dsa_mcqs_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "dsa_mcqs_slug_key" ON "dsa_mcqs"("slug")`,
  `CREATE TABLE IF NOT EXISTS "dsa_enrollments" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "program_id" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "dsa_enrollments_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "dsa_enrollments_user_id_program_id_key" ON "dsa_enrollments"("user_id", "program_id")`,
  `CREATE TABLE IF NOT EXISTS "dsa_week_attempts" (
    "id" UUID NOT NULL,
    "enrollment_id" UUID NOT NULL,
    "week_id" UUID NOT NULL,
    "attempt_number" INTEGER NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'official',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "status" TEXT NOT NULL DEFAULT 'in_progress',
    "assessment_percent" DECIMAL(5,2),
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMP(3),
    CONSTRAINT "dsa_week_attempts_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "dsa_week_attempts_enrollment_id_week_id_attempt_number_kind_key"
    ON "dsa_week_attempts"("enrollment_id", "week_id", "attempt_number", "kind")`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "dsa_week_attempts_one_active_official"
    ON "dsa_week_attempts"("enrollment_id", "week_id")
    WHERE "is_active" = true AND "kind" = 'official'`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "dsa_week_attempts_one_active_practice"
    ON "dsa_week_attempts"("enrollment_id", "week_id")
    WHERE "is_active" = true AND "kind" = 'practice'`,
  `CREATE TABLE IF NOT EXISTS "dsa_day_progress" (
    "id" UUID NOT NULL,
    "week_attempt_id" UUID NOT NULL,
    "day_id" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'locked',
    "started_at" TIMESTAMP(3),
    "completed_at" TIMESTAMP(3),
    "mcq_percent" DECIMAL(5,2),
    "coding_solved" INTEGER NOT NULL DEFAULT 0,
    "fail_reason" TEXT,
    CONSTRAINT "dsa_day_progress_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "dsa_day_progress_week_attempt_id_day_id_key" ON "dsa_day_progress"("week_attempt_id", "day_id")`,
  `CREATE TABLE IF NOT EXISTS "dsa_day_assignments" (
    "id" UUID NOT NULL,
    "day_progress_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "problem_id" UUID,
    "mcq_id" UUID,
    "sort_order" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "dsa_day_assignments_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE TABLE IF NOT EXISTS "dsa_code_submissions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "week_attempt_id" UUID NOT NULL,
    "problem_id" UUID NOT NULL,
    "language" TEXT NOT NULL,
    "source_code" TEXT NOT NULL,
    "passed" INTEGER NOT NULL DEFAULT 0,
    "total" INTEGER NOT NULL DEFAULT 0,
    "score_percent" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL,
    "stdout" TEXT,
    "stderr" TEXT,
    "runtime_ms" INTEGER,
    "memory_kb" INTEGER,
    "kind" TEXT NOT NULL DEFAULT 'official',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "dsa_code_submissions_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE TABLE IF NOT EXISTS "dsa_mcq_attempts" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "week_attempt_id" UUID NOT NULL,
    "mcq_id" UUID NOT NULL,
    "selected" TEXT NOT NULL,
    "is_correct" BOOLEAN NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'official',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "dsa_mcq_attempts_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE TABLE IF NOT EXISTS "dsa_qualifications" (
    "id" UUID NOT NULL,
    "enrollment_id" UUID NOT NULL,
    "week_attempt_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'weekly_dsa_completion',
    "status" TEXT NOT NULL DEFAULT 'qualified',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "dsa_qualifications_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "dsa_qualifications_enrollment_id_week_attempt_id_key"
    ON "dsa_qualifications"("enrollment_id", "week_attempt_id")`,
  `CREATE TABLE IF NOT EXISTS "dsa_audit_events" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "event_type" TEXT NOT NULL,
    "payload" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "dsa_audit_events_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE TABLE IF NOT EXISTS "dsa_roster" (
    "id" UUID NOT NULL,
    "roll_number" TEXT NOT NULL,
    "full_name" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "dsa_roster_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "dsa_roster_roll_number_key" ON "dsa_roster"("roll_number")`,
  `CREATE INDEX IF NOT EXISTS "dsa_roster_is_active_idx" ON "dsa_roster"("is_active")`,
  `CREATE TABLE IF NOT EXISTS "dsa_journey_missions" (
    "id" UUID NOT NULL,
    "mission_key" TEXT NOT NULL,
    "topic_key" TEXT NOT NULL,
    "day_id" UUID NOT NULL,
    "focus_problem_slug" TEXT,
    "sort_order" INTEGER NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "dsa_journey_missions_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "dsa_journey_missions_mission_key_key" ON "dsa_journey_missions"("mission_key")`,
  `CREATE INDEX IF NOT EXISTS "dsa_journey_missions_topic_key_idx" ON "dsa_journey_missions"("topic_key")`,
  `CREATE INDEX IF NOT EXISTS "dsa_journey_missions_day_id_idx" ON "dsa_journey_missions"("day_id")`,
  `CREATE INDEX IF NOT EXISTS "dsa_journey_missions_is_active_idx" ON "dsa_journey_missions"("is_active")`,
];

async function addFk(sql: string) {
  try {
    await prisma.$executeRawUnsafe(sql);
  } catch {
    /* already exists or parent table not ready */
  }
}

/** Creates DSA tables if this database was deployed before the portal existed. */
export async function ensureDsaTables(): Promise<void> {
  if (process.env.DISABLE_RUNTIME_DDL === 'true') return;
  if (!tablesReady) {
    if (!(await dsaProgramsTableExists())) {
      for (const sql of STATEMENTS) {
        await prisma.$executeRawUnsafe(sql);
      }
      // FKs applied below after both branches
      await applyDsaForeignKeys();
    } else {
      // Programs exist from an earlier deploy — still ensure roster + journey mapping tables.
      await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "dsa_roster" (
        "id" UUID NOT NULL,
        "roll_number" TEXT NOT NULL,
        "full_name" TEXT,
        "is_active" BOOLEAN NOT NULL DEFAULT true,
        "note" TEXT,
        "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "dsa_roster_pkey" PRIMARY KEY ("id")
      )`);
      await prisma.$executeRawUnsafe(
        `CREATE UNIQUE INDEX IF NOT EXISTS "dsa_roster_roll_number_key" ON "dsa_roster"("roll_number")`,
      );
      await prisma.$executeRawUnsafe(
        `CREATE INDEX IF NOT EXISTS "dsa_roster_is_active_idx" ON "dsa_roster"("is_active")`,
      );
    }
    tablesReady = true;
  }

  // Always verify journey table — older warm instances may have cached tablesReady
  // before this table existed in code/migrations.
  await ensureDsaJourneyMissionsTable();
  // Coding-bank columns on dsa_problems / dsa_code_submissions (Prisma SELECTs them).
  await ensureDsaSchemaExtensions();
  await syncRosterFromEnv();
}

async function applyDsaForeignKeys() {
  await addFk(
    `ALTER TABLE "dsa_levels" ADD CONSTRAINT "dsa_levels_program_id_fkey" FOREIGN KEY ("program_id") REFERENCES "dsa_programs"("id") ON DELETE CASCADE ON UPDATE CASCADE`,
  );
  await addFk(
    `ALTER TABLE "dsa_weeks" ADD CONSTRAINT "dsa_weeks_level_id_fkey" FOREIGN KEY ("level_id") REFERENCES "dsa_levels"("id") ON DELETE CASCADE ON UPDATE CASCADE`,
  );
  await addFk(
    `ALTER TABLE "dsa_days" ADD CONSTRAINT "dsa_days_week_id_fkey" FOREIGN KEY ("week_id") REFERENCES "dsa_weeks"("id") ON DELETE CASCADE ON UPDATE CASCADE`,
  );
  await addFk(
    `ALTER TABLE "dsa_problems" ADD CONSTRAINT "dsa_problems_topic_id_fkey" FOREIGN KEY ("topic_id") REFERENCES "dsa_topics"("id") ON DELETE RESTRICT ON UPDATE CASCADE`,
  );
  await addFk(
    `ALTER TABLE "dsa_mcqs" ADD CONSTRAINT "dsa_mcqs_topic_id_fkey" FOREIGN KEY ("topic_id") REFERENCES "dsa_topics"("id") ON DELETE RESTRICT ON UPDATE CASCADE`,
  );
  await addFk(
    `ALTER TABLE "dsa_enrollments" ADD CONSTRAINT "dsa_enrollments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE`,
  );
  await addFk(
    `ALTER TABLE "dsa_enrollments" ADD CONSTRAINT "dsa_enrollments_program_id_fkey" FOREIGN KEY ("program_id") REFERENCES "dsa_programs"("id") ON DELETE CASCADE ON UPDATE CASCADE`,
  );
  await addFk(
    `ALTER TABLE "dsa_week_attempts" ADD CONSTRAINT "dsa_week_attempts_enrollment_id_fkey" FOREIGN KEY ("enrollment_id") REFERENCES "dsa_enrollments"("id") ON DELETE CASCADE ON UPDATE CASCADE`,
  );
  await addFk(
    `ALTER TABLE "dsa_week_attempts" ADD CONSTRAINT "dsa_week_attempts_week_id_fkey" FOREIGN KEY ("week_id") REFERENCES "dsa_weeks"("id") ON DELETE CASCADE ON UPDATE CASCADE`,
  );
  await addFk(
    `ALTER TABLE "dsa_day_progress" ADD CONSTRAINT "dsa_day_progress_week_attempt_id_fkey" FOREIGN KEY ("week_attempt_id") REFERENCES "dsa_week_attempts"("id") ON DELETE CASCADE ON UPDATE CASCADE`,
  );
  await addFk(
    `ALTER TABLE "dsa_day_progress" ADD CONSTRAINT "dsa_day_progress_day_id_fkey" FOREIGN KEY ("day_id") REFERENCES "dsa_days"("id") ON DELETE CASCADE ON UPDATE CASCADE`,
  );
  await addFk(
    `ALTER TABLE "dsa_day_assignments" ADD CONSTRAINT "dsa_day_assignments_day_progress_id_fkey" FOREIGN KEY ("day_progress_id") REFERENCES "dsa_day_progress"("id") ON DELETE CASCADE ON UPDATE CASCADE`,
  );
  await addFk(
    `ALTER TABLE "dsa_code_submissions" ADD CONSTRAINT "dsa_code_submissions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE`,
  );
  await addFk(
    `ALTER TABLE "dsa_code_submissions" ADD CONSTRAINT "dsa_code_submissions_week_attempt_id_fkey" FOREIGN KEY ("week_attempt_id") REFERENCES "dsa_week_attempts"("id") ON DELETE CASCADE ON UPDATE CASCADE`,
  );
  await addFk(
    `ALTER TABLE "dsa_code_submissions" ADD CONSTRAINT "dsa_code_submissions_problem_id_fkey" FOREIGN KEY ("problem_id") REFERENCES "dsa_problems"("id") ON DELETE RESTRICT ON UPDATE CASCADE`,
  );
  await addFk(
    `ALTER TABLE "dsa_mcq_attempts" ADD CONSTRAINT "dsa_mcq_attempts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE`,
  );
  await addFk(
    `ALTER TABLE "dsa_mcq_attempts" ADD CONSTRAINT "dsa_mcq_attempts_mcq_id_fkey" FOREIGN KEY ("mcq_id") REFERENCES "dsa_mcqs"("id") ON DELETE RESTRICT ON UPDATE CASCADE`,
  );
  await addFk(
    `ALTER TABLE "dsa_qualifications" ADD CONSTRAINT "dsa_qualifications_enrollment_id_fkey" FOREIGN KEY ("enrollment_id") REFERENCES "dsa_enrollments"("id") ON DELETE CASCADE ON UPDATE CASCADE`,
  );
  await addFk(
    `ALTER TABLE "dsa_qualifications" ADD CONSTRAINT "dsa_qualifications_week_attempt_id_fkey" FOREIGN KEY ("week_attempt_id") REFERENCES "dsa_week_attempts"("id") ON DELETE RESTRICT ON UPDATE CASCADE`,
  );
  await addFk(
    `ALTER TABLE "dsa_audit_events" ADD CONSTRAINT "dsa_audit_events_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE`,
  );
  await addFk(
    `ALTER TABLE "dsa_journey_missions" ADD CONSTRAINT "dsa_journey_missions_day_id_fkey" FOREIGN KEY ("day_id") REFERENCES "dsa_days"("id") ON DELETE CASCADE ON UPDATE CASCADE`,
  );
}

/** Optional: DSA_ROSTER_ROLLS=21CS001,21CS002 (comma-separated). */
async function syncRosterFromEnv(): Promise<void> {
  const raw = process.env.DSA_ROSTER_ROLLS?.trim();
  if (!raw) return;
  const rolls = raw
    .split(/[,;\n]+/)
    .map((r) => r.trim().toUpperCase().replace(/\s+/g, ''))
    .filter(Boolean);
  for (const rollNumber of rolls) {
    try {
      await prisma.$executeRaw`
        INSERT INTO "dsa_roster" ("id", "roll_number", "is_active", "note", "created_at", "updated_at")
        VALUES (gen_random_uuid(), ${rollNumber}, true, 'env:DSA_ROSTER_ROLLS', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
        ON CONFLICT ("roll_number") DO UPDATE SET "is_active" = true, "updated_at" = CURRENT_TIMESTAMP
      `;
    } catch {
      /* ignore until table exists */
    }
  }
}

export function isMissingDsaTableError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  return (
    /dsa_/i.test(message) &&
    (/does not exist/i.test(message) ||
      /P2021/.test(message) ||
      /P2022/.test(message) ||
      /relation .* does not exist/i.test(message) ||
      /column .* does not exist/i.test(message))
  );
}

/**
 * Additive columns required by the current Prisma schema for the coding bank.
 * Portable across Postgres versions (information_schema check + ADD COLUMN).
 */
export async function ensureDsaSchemaExtensions(): Promise<void> {
  if (process.env.DISABLE_RUNTIME_DDL === 'true') return;
  const problemColumns: Array<{ name: string; ddl: string }> = [
    { name: 'student_explanation', ddl: 'TEXT' },
    { name: 'source_bank_key', ddl: 'TEXT' },
    { name: 'category_label', ddl: 'TEXT' },
    { name: 'tags_json', ddl: 'JSONB' },
    { name: 'reference_solutions_json', ddl: 'JSONB' },
    { name: 'reference_solution_status', ddl: `TEXT NOT NULL DEFAULT 'missing'` },
    { name: 'time_limit_ms', ddl: 'INTEGER' },
    { name: 'memory_limit_kb', ddl: 'INTEGER' },
    { name: 'contest_bank', ddl: 'BOOLEAN NOT NULL DEFAULT false' },
  ];

  const submissionColumns: Array<{ name: string; ddl: string }> = [
    { name: 'compile_ok', ddl: 'BOOLEAN' },
    { name: 'failure_type', ddl: 'TEXT' },
    { name: 'public_passed', ddl: 'INTEGER' },
    { name: 'public_total', ddl: 'INTEGER' },
    { name: 'hidden_passed', ddl: 'INTEGER' },
    { name: 'hidden_total', ddl: 'INTEGER' },
  ];

  async function existingColumns(table: string): Promise<Set<string>> {
    const rows = await prisma.$queryRaw<Array<{ column_name: string }>>`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = ${table}
    `;
    return new Set(rows.map((r) => r.column_name));
  }

  async function addMissing(
    table: string,
    cols: Array<{ name: string; ddl: string }>,
  ): Promise<void> {
    if (!(await dsaTableExists(table))) return;
    const existing = await existingColumns(table);
    for (const col of cols) {
      if (existing.has(col.name)) continue;
      try {
        await prisma.$executeRawUnsafe(
          `ALTER TABLE "${table}" ADD COLUMN "${col.name}" ${col.ddl}`,
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (!/already exists|duplicate/i.test(msg)) {
          console.error(`[dsa] failed adding ${table}.${col.name}:`, msg.slice(0, 300));
          throw err;
        }
      }
    }
  }

  await addMissing('dsa_problems', problemColumns);
  await addMissing('dsa_code_submissions', submissionColumns);

  try {
    await prisma.$executeRawUnsafe(
      `ALTER TABLE "dsa_code_submissions" ALTER COLUMN "week_attempt_id" DROP NOT NULL`,
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!/does not exist|already|cannot/i.test(msg)) {
      console.warn('[dsa] week_attempt_id nullability:', msg.slice(0, 200));
    }
  }

  for (const sql of [
    `CREATE UNIQUE INDEX IF NOT EXISTS "dsa_problems_source_bank_key_key" ON "dsa_problems"("source_bank_key")`,
    `CREATE INDEX IF NOT EXISTS "dsa_problems_contest_bank_is_active_idx" ON "dsa_problems"("contest_bank", "is_active")`,
  ]) {
    try {
      await prisma.$executeRawUnsafe(sql);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!/already exists|duplicate/i.test(msg)) {
        console.warn('[dsa] index ensure warning:', msg.slice(0, 200));
      }
    }
  }

  const problemCols = await existingColumns('dsa_problems');
  if (await dsaTableExists('dsa_problems') && !problemCols.has('student_explanation')) {
    throw new Error(
      'Failed to add dsa_problems.student_explanation — check DB ALTER TABLE permissions.',
    );
  }

  await dropDsaContestStorage();
}

/** Remove DSA contest tables and contest-only submission columns. */
export async function dropDsaContestStorage(): Promise<void> {
  const statements = [
    `ALTER TABLE IF EXISTS "dsa_code_submissions" DROP CONSTRAINT IF EXISTS "dsa_code_submissions_contest_id_fkey"`,
    `ALTER TABLE IF EXISTS "dsa_code_submissions" DROP CONSTRAINT IF EXISTS "dsa_code_submissions_contest_attempt_id_fkey"`,
    `DROP INDEX IF EXISTS "dsa_code_submissions_contest_attempt_id_problem_id_created_at_idx"`,
    `DROP INDEX IF EXISTS "dsa_code_submissions_contest_id_created_at_idx"`,
    `DELETE FROM "dsa_code_submissions" WHERE "contest_id" IS NOT NULL OR "contest_attempt_id" IS NOT NULL`,
    `ALTER TABLE IF EXISTS "dsa_code_submissions" DROP COLUMN IF EXISTS "contest_id"`,
    `ALTER TABLE IF EXISTS "dsa_code_submissions" DROP COLUMN IF EXISTS "contest_attempt_id"`,
    `DROP TABLE IF EXISTS "dsa_coding_contest_attempts" CASCADE`,
    `DROP TABLE IF EXISTS "dsa_coding_contest_problems" CASCADE`,
    `DROP TABLE IF EXISTS "dsa_coding_contests" CASCADE`,
  ];

  for (const sql of statements) {
    try {
      await prisma.$executeRawUnsafe(sql);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!/does not exist|undefined column/i.test(msg)) {
        console.warn('[dsa] contest storage drop warning:', msg.slice(0, 200));
      }
    }
  }
}
