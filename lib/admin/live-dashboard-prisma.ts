import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import type { ExamScheduleRow } from '@/lib/exam-schedule';
import { isScheduleLiveNow, resolveExamScheduleStatus } from '@/lib/exam-schedule';
import { rollNumberFromUser } from '@/lib/admin/roll-number';
import {
  ELEVATEX_EXAM_NAME,
  ELEVATEX_MODULE_KEY,
  isElevateXAttemptTitle,
  isElevateXModule,
  isElevateXTestId,
} from '@/lib/elevatex';
import { isCompletedAttemptStatus, isInProgressStatus } from '@/lib/attempt-status';
import { scheduleEndMs, scheduleStartMs } from '@/lib/exam-schedule';
import {
  loadAdminStudentsPrisma,
  loadAllAttemptsRollupPrisma,
} from '@/lib/admin/attempts-rollup-prisma';
import type { RollupAttempt } from '@/lib/admin/attempts-rollup';
import type { ElevateXInProgressRow } from '@/lib/admin/elevatex-results-prisma';
import type { LiveBoardEntry, LiveExamBoard, LiveWritingEntry } from '@/lib/admin/live-dashboard-data';
import {
  attemptInLiveExamSession,
  liveSessionSinceWithGrace,
  SESSION_END_GRACE_MS,
} from '@/lib/admin/live-exam-session';
import { livePartialScoreFromAttemptRow } from '@/lib/admin/elevatex-partial-score';
import { parseElevateXScorecardFromAnswers } from '@/lib/placement/scorecard-payload';
import { resolveStoredPercent, testIdsMatch } from '@/lib/test-attempts';
import { syncExpiredLiveExamSchedulesPrisma } from '@/lib/exam-schedule-sync';
import {
  ensureDsaHardOpenTables,
  examIdFromDsaHardOpenTestId,
  isDsaHardOpenTestId,
} from '@/lib/exams/dsa-hard-open';

/** Prisma filter matching {@link isLiveForDashboard} — no row cap so rescheduled exams are not dropped. */
function examScheduleLiveWindowWhere(now: Date): Prisma.ExamScheduleWhereInput {
  return {
    AND: [
      {
        OR: [{ endsAt: null }, { endsAt: { gte: now } }],
      },
      {
        OR: [{ startsAt: { lte: now } }, { startsAt: null }],
      },
      {
        OR: [{ status: 'live' }, { status: { in: ['scheduled', 'draft'] } }],
      },
    ],
  };
}

function evaloraModuleLiveWindowWhere(now: Date): Prisma.EvaloraModuleScheduleWhereInput {
  return {
    AND: [
      { status: { not: 'ended' } },
      {
        OR: [{ endsAt: null }, { endsAt: { gte: now } }],
      },
      { startsAt: { lte: now } },
      {
        OR: [{ status: 'live' }, { status: 'scheduled' }],
      },
    ],
  };
}

function mapSchedule(row: {
  id: string;
  testId: string | null;
  title: string | null;
  status: string;
  startsAt: Date | null;
  endsAt: Date | null;
  targetDepartments: unknown;
  targetYears: unknown;
  slotNumber: number | null;
  facultyExamRequestId?: string | null;
}): ExamScheduleRow {
  const nowIso = new Date().toISOString();
  return {
    id: row.id,
    title: row.title ?? 'Exam',
    description: null,
    notice: null,
    faculty_exam_request_id: row.facultyExamRequestId ?? null,
    test_id: row.testId ?? '',
    status: row.status === 'live' || row.status === 'ended' ? row.status : 'scheduled',
    starts_at: row.startsAt?.toISOString() ?? nowIso,
    ends_at: row.endsAt?.toISOString() ?? null,
    target_departments: (row.targetDepartments as string[]) ?? [],
    target_years: (row.targetYears as string[]) ?? [],
    slot_number: row.slotNumber,
    slot_capacity: null,
    created_by: null,
    created_at: nowIso,
    updated_at: nowIso,
  };
}

export function isElevateXSchedule(schedule: ExamScheduleRow): boolean {
  return (
    isElevateXModule(schedule.test_id) ||
    isElevateXTestId(schedule.test_id) ||
    /elevatex/i.test(schedule.title ?? '')
  );
}

export function isDsaHardOpenSchedule(schedule: ExamScheduleRow): boolean {
  return isDsaHardOpenTestId(schedule.test_id);
}

/**
 * Published Exam rows (open-link, hard coding, builder publishes) that are in-window
 * but may not have an ExamSchedule — surface them on the live dashboard with the exam title.
 */
async function listPublishedExamsAsLiveSchedules(now: number): Promise<ExamScheduleRow[]> {
  const nowDate = new Date(now);
  const exams = await prisma.exam.findMany({
    where: {
      status: 'published',
      publishedTestId: { not: null },
      startTime: { lte: nowDate },
      endTime: { gte: nowDate },
    },
    orderBy: { updatedAt: 'desc' },
    take: 100,
  });

  const out: ExamScheduleRow[] = [];
  for (const exam of exams) {
    const testId = String(exam.publishedTestId ?? '').trim();
    if (!testId || testId === 'pending') continue;
    const mapped: ExamScheduleRow = {
      id: `exam-live:${exam.id}`,
      title: exam.title?.trim() || 'Published exam',
      description: exam.description ?? null,
      notice: exam.openLinkEnabled
        ? isDsaHardOpenTestId(testId)
          ? 'Hard coding open link'
          : 'Open exam link'
        : null,
      faculty_exam_request_id: exam.facultyExamRequestId ?? null,
      test_id: testId,
      status: 'live',
      starts_at: exam.startTime.toISOString(),
      ends_at: exam.endTime.toISOString(),
      target_departments: [],
      target_years: isDsaHardOpenTestId(testId) ? ['IV Year'] : [],
      slot_number: null,
      slot_capacity: null,
      created_by: exam.createdBy ?? null,
      created_at: exam.createdAt.toISOString(),
      updated_at: exam.updatedAt.toISOString(),
    };
    if (isLiveForDashboard(mapped, now)) out.push(mapped);
  }
  return out;
}

function mergeLiveSchedulesPreferringTitled(
  primary: ExamScheduleRow[],
  extra: ExamScheduleRow[],
): ExamScheduleRow[] {
  const byKey = new Map<string, ExamScheduleRow>();
  const keyOf = (s: ExamScheduleRow) => {
    const tid = String(s.test_id ?? '').trim();
    if (tid) return `tid:${tid}`;
    return `id:${s.id}`;
  };
  for (const s of primary) byKey.set(keyOf(s), s);
  for (const s of extra) {
    const k = keyOf(s);
    const prev = byKey.get(k);
    if (!prev) {
      byKey.set(k, s);
      continue;
    }
    const prevTitle = (prev.title ?? '').trim();
    const nextTitle = (s.title ?? '').trim();
    if (!nextTitle) continue;
    const prevWeak =
      prevTitle.length < 3 ||
      /^exam$/i.test(prevTitle) ||
      (prevTitle.toLowerCase() === 'elevatex' && !/elevatex/i.test(nextTitle));
    if (prevWeak || nextTitle.length > prevTitle.length) {
      byKey.set(k, { ...prev, title: nextTitle });
    }
  }
  return Array.from(byKey.values());
}

function isLiveForDashboard(schedule: ExamScheduleRow, now = Date.now()): boolean {
  if (schedule.status === 'ended') return false;

  const resolved = resolveExamScheduleStatus(schedule, now);
  if (resolved.display === 'window_ended' || resolved.display === 'ended') return false;
  if (resolved.display === 'live' || isScheduleLiveNow(schedule, now)) return true;

  // Scheduled slot inside its window (students may already be on /placement/take).
  if (schedule.status === 'scheduled') {
    const start = scheduleStartMs(schedule.starts_at);
    const end = scheduleEndMs(schedule.ends_at);
    if (start <= now && (end === null || end >= now)) return true;
  }

  return false;
}

/** When no schedule passes the live filter, attach the current DB live ElevateX module only (no stale-activity fallback). */
export async function ensureElevateXLiveScheduleFallback(
  live: ExamScheduleRow[],
): Promise<ExamScheduleRow[]> {
  if (live.length > 0) return live;

  const now = Date.now();
  const module = await prisma.evaloraModuleSchedule.findFirst({
    where: {
      moduleKey: ELEVATEX_MODULE_KEY,
      status: { in: ['live', 'scheduled'] },
    },
    orderBy: { startsAt: 'desc' },
  });

  if (!module) return live;

  const mapped: ExamScheduleRow = {
    id: module.id,
    title: module.title?.trim() || ELEVATEX_EXAM_NAME,
    description: null,
    notice: module.notice ?? null,
    faculty_exam_request_id: null,
    test_id: module.moduleKey,
    status: module.status === 'live' ? 'live' : 'scheduled',
    starts_at: module.startsAt.toISOString(),
    ends_at: module.endsAt?.toISOString() ?? null,
    target_departments: Array.isArray(module.targetDepartments)
      ? (module.targetDepartments as string[])
      : [],
    target_years: Array.isArray(module.targetYears) ? (module.targetYears as string[]) : [],
    slot_number: null,
    slot_capacity: null,
    created_by: module.createdBy ?? null,
    created_at: module.createdAt.toISOString(),
    updated_at: module.updatedAt.toISOString(),
  };
  return isLiveForDashboard(mapped, now) ? [mapped] : live;
}

export async function listLiveExamSchedulesPrisma(): Promise<ExamScheduleRow[]> {
  const now = Date.now();
  const nowDate = new Date(now);
  await syncExpiredLiveExamSchedulesPrisma(now);

  const [rows, moduleRows] = await Promise.all([
    prisma.examSchedule.findMany({
      where: examScheduleLiveWindowWhere(nowDate),
      orderBy: [{ updatedAt: 'desc' }, { startsAt: 'desc' }],
    }),
    prisma.evaloraModuleSchedule.findMany({
      where: evaloraModuleLiveWindowWhere(nowDate),
      orderBy: [{ updatedAt: 'desc' }, { startsAt: 'desc' }],
    }),
  ]);

  const live: ExamScheduleRow[] = [];
  for (const row of rows) {
    const mapped = mapSchedule(row);
    if (isLiveForDashboard(mapped, now)) live.push(mapped);
  }
  for (const row of moduleRows) {
    const mapped: ExamScheduleRow = {
      id: row.id,
      title:
        row.title?.trim() ||
        (isElevateXModule(row.moduleKey) ? 'ElevateX' : row.moduleKey.replace(/_/g, ' ')),
      description: null,
      notice: row.notice ?? null,
      faculty_exam_request_id: null,
      test_id: row.moduleKey,
      status: row.status === 'live' || row.status === 'ended' ? row.status : 'scheduled',
      starts_at: row.startsAt.toISOString(),
      ends_at: row.endsAt?.toISOString() ?? null,
      target_departments: Array.isArray(row.targetDepartments)
        ? (row.targetDepartments as string[])
        : [],
      target_years: Array.isArray(row.targetYears) ? (row.targetYears as string[]) : [],
      slot_number: null,
      slot_capacity: null,
      created_by: row.createdBy ?? null,
      created_at: row.createdAt.toISOString(),
      updated_at: row.updatedAt.toISOString(),
    };
    if (isLiveForDashboard(mapped, now)) live.push(mapped);
  }

  const publishedExams = await listPublishedExamsAsLiveSchedules(now);
  const merged = mergeLiveSchedulesPreferringTitled(live, publishedExams);

  const sorted = merged.sort(
    (a, b) => new Date(a.starts_at).getTime() - new Date(b.starts_at).getTime(),
  );
  return ensureElevateXLiveScheduleFallback(sorted);
}

function scheduleAttemptMatchWhere(schedule: ExamScheduleRow): Prisma.TestAttemptWhereInput | null {
  const testId = String(schedule.test_id ?? '').trim();
  if (isElevateXSchedule(schedule)) {
    return {
      OR: [
        { testTitle: { contains: 'ElevateX', mode: 'insensitive' } },
        { testTitle: { contains: ELEVATEX_EXAM_NAME, mode: 'insensitive' } },
      ],
    };
  }
  const title = schedule.title?.trim();
  if (testId && !isElevateXTestId(testId)) {
    return {
      OR: [
        { testId },
        ...(title && title.length > 2
          ? [{ testTitle: { contains: title.slice(0, 48), mode: 'insensitive' as const } }]
          : []),
        { testTitle: { contains: 'Department', mode: 'insensitive' as const } },
      ],
    };
  }
  if (title && title.length > 2) {
    return {
      OR: [
        { testTitle: { contains: title.slice(0, 48), mode: 'insensitive' } },
        { testTitle: { contains: 'Department', mode: 'insensitive' } },
      ],
    };
  }
  return null;
}

function mapFreshAttemptRow(
  row: {
    id: string;
    userId: string;
    testId: string | null;
    testTitle: string | null;
    status: string;
    createdAt: Date;
    completedAt: Date | null;
    percentageScore: { toNumber?: () => number } | number | null;
    score: { toNumber?: () => number } | number | null;
    totalScore: { toNumber?: () => number } | number | null;
    answers: unknown;
    timeTaken: number | null;
  },
  schedule: ExamScheduleRow,
): RollupAttempt | null {
  const num = (v: { toNumber?: () => number } | number | null) =>
    v == null ? null : typeof v === 'number' ? v : Number(v);

  const created_at = row.createdAt.toISOString();
  const completed_at = row.completedAt?.toISOString() ?? null;
  const inSession = attemptInLiveExamSession({ created_at, completed_at }, schedule);
  const elevateX = isElevateXSchedule(schedule);
  const partial = livePartialScoreFromAttemptRow({
    answers: row.answers,
    percentageScore: num(row.percentageScore),
    score: num(row.score),
    totalScore: num(row.totalScore),
  });
  const submitted =
    Boolean(completed_at) || isCompletedAttemptStatus(row.status, completed_at);
  const inProgress =
    !submitted && partial > 0 && isInProgressStatus(row.status);
  const writingLive =
    !submitted && isInProgressStatus(row.status) && inSession;

  if (!inSession && !inProgress && !writingLive && !submitted) return null;

  if (submitted && completed_at && !inSession) {
    const completedMs = new Date(completed_at).getTime();
    const startMs = scheduleStartMs(schedule.starts_at) - 2 * 60 * 1000;
    const endMs = scheduleEndMs(schedule.ends_at);
    if (completedMs < startMs) return null;
    if (endMs != null && completedMs > endMs + SESSION_END_GRACE_MS) return null;
  }

  const scorecard = elevateX ? parseElevateXScorecardFromAnswers(row.answers) : null;
  const score = scorecard ? scorecard.percentage : partial;

  return {
    id: row.id,
    user_id: row.userId,
    test_id: row.testId,
    test_name: row.testTitle ?? schedule.title ?? 'Live exam',
    score,
    earned_marks: scorecard ? scorecard.earnedMarks : num(row.totalScore),
    total_marks: scorecard ? scorecard.totalMarks : null,
    status: submitted ? 'completed' : String(row.status ?? 'in_progress'),
    created_at,
    completed_at,
    time_taken: row.timeTaken,
    source: 'test_attempts',
  };
}

/** Pull live rows directly from RDS so submits / proctor auto-submits appear immediately. */
async function loadDsaHardOpenAttemptsAsRollup(
  schedule: ExamScheduleRow,
): Promise<RollupAttempt[]> {
  const examId = examIdFromDsaHardOpenTestId(String(schedule.test_id ?? ''));
  if (!examId) return [];
  await ensureDsaHardOpenTables();
  type Row = {
    id: string;
    user_id: string;
    status: string;
    total_score: number;
    max_score: number;
    started_at: Date;
    submitted_at: Date | null;
    updated_at: Date;
  };
  const rows = await prisma.$queryRawUnsafe<Row[]>(
    `SELECT "id","user_id","status","total_score","max_score","started_at","submitted_at","updated_at"
     FROM "dsa_hard_open_attempts"
     WHERE "exam_id" = $1::uuid
     ORDER BY "updated_at" DESC
     LIMIT 800`,
    examId,
  );
  return rows.map((row) => {
    const submitted = row.status === 'submitted' || Boolean(row.submitted_at);
    const max = Number(row.max_score) || 100;
    const score =
      max > 0 ? Math.round((Number(row.total_score) / max) * 10000) / 100 : 0;
    return {
      id: row.id,
      user_id: row.user_id,
      test_id: schedule.test_id,
      test_name: schedule.title,
      score,
      status: submitted ? 'completed' : 'in_progress',
      created_at: new Date(row.started_at).toISOString(),
      completed_at: row.submitted_at ? new Date(row.submitted_at).toISOString() : null,
      time_taken: null,
      source: 'test_attempts',
    };
  });
}

/** Pull live rows directly from RDS so submits / proctor auto-submits appear immediately. */
async function loadFreshScheduleAttemptsPrisma(schedule: ExamScheduleRow): Promise<RollupAttempt[]> {
  if (isDsaHardOpenSchedule(schedule)) {
    return loadDsaHardOpenAttemptsAsRollup(schedule);
  }

  const matchWhere = scheduleAttemptMatchWhere(schedule);
  if (!matchWhere) return [];

  const since = liveSessionSinceWithGrace(schedule);
  const rows = await prisma.testAttempt.findMany({
    where: {
      AND: [
        matchWhere,
        {
          OR: [
            { createdAt: { gte: since } },
            { completedAt: { gte: since } },
            { startedAt: { gte: since } },
          ],
        },
      ],
    },
    orderBy: [{ completedAt: 'desc' }, { createdAt: 'desc' }],
    take: 6000,
  });

  const out: RollupAttempt[] = [];
  for (const row of rows) {
    const mapped = mapFreshAttemptRow(row, schedule);
    if (mapped) out.push(mapped);
  }
  return out;
}

/** Prefer completed attempts over stale in-progress autosave / heartbeat rows. */
function pickBetterAttempt(prev: RollupAttempt, next: RollupAttempt): RollupAttempt {
  const prevDone = isCompletedAttemptStatus(prev.status, prev.completed_at);
  const nextDone = isCompletedAttemptStatus(next.status, next.completed_at);
  if (prevDone && !nextDone) return prev;
  if (!prevDone && nextDone) return next;
  const prevAt = new Date(prev.completed_at ?? prev.created_at).getTime();
  const nextAt = new Date(next.completed_at ?? next.created_at).getTime();
  return nextAt >= prevAt ? next : prev;
}

function attemptMatchesSchedule(attempt: RollupAttempt, schedule: ExamScheduleRow): boolean {
  const testId = String(schedule.test_id ?? '').trim();
  if (isDsaHardOpenTestId(testId)) {
    return Boolean(attempt.test_id && testIdsMatch(attempt.test_id, testId));
  }
  if (testId && attempt.test_id && testIdsMatch(attempt.test_id, testId)) return true;
  if (isElevateXModule(testId) || isElevateXTestId(testId)) {
    if (attempt.test_id && isElevateXTestId(attempt.test_id)) return true;
    if (isElevateXAttemptTitle(attempt.test_name)) return true;
  }
  const title = schedule.title?.toLowerCase() ?? '';
  if (title.length > 2 && attempt.test_name.toLowerCase().includes(title)) return true;
  if (isElevateXSchedule(schedule) && isElevateXAttemptTitle(attempt.test_name)) return true;
  return false;
}

/** Rank live board by current score (partial or final) — not submit order. */
export function sortLiveBoardEntries(entries: LiveBoardEntry[]): LiveBoardEntry[] {
  const sorted = [...entries].sort(
    (a, b) =>
      b.score - a.score ||
      a.roll_number.localeCompare(b.roll_number, undefined, { numeric: true }) ||
      a.student_name.localeCompare(b.student_name),
  );
  sorted.forEach((e, i) => {
    e.rank = i + 1;
  });
  return sorted;
}

function liveBoardStats(entries: LiveBoardEntry[]) {
  const submitted = entries.filter((e) => e.submitted_at);
  const top = entries[0] ?? null;
  return {
    submitted_count: submitted.length,
    in_progress_count: entries.length - submitted.length,
    highest_score: entries.length ? Math.max(...entries.map((e) => e.score)) : 0,
    top_scorer: top
      ? {
          student_name: top.student_name,
          roll_number: top.roll_number,
          score: top.score,
        }
      : null,
  };
}

function toBoardEntry(
  attempt: RollupAttempt,
  student: { roll_number: string; full_name: string | null; email: string },
  rank: number,
): LiveBoardEntry {
  const submitted = isCompletedAttemptStatus(attempt.status, attempt.completed_at);
  const writing = isInProgressStatus(attempt.status) && !submitted;
  return {
    attempt_id: attempt.id,
    user_id: attempt.user_id,
    roll_number: student.roll_number,
    student_name: student.full_name?.trim() || student.email || 'Student',
    score: attempt.score,
    earned_marks: attempt.earned_marks ?? null,
    total_marks: attempt.total_marks ?? null,
    status: submitted ? 'completed' : writing ? 'in_progress' : attempt.status,
    submitted_at: submitted ? attempt.completed_at ?? attempt.created_at : null,
    updated_at: attempt.completed_at ?? attempt.created_at,
    rank,
  };
}

/** User ids who submitted ElevateX during the current live session (for live dashboard). */
export async function loadElevateXLiveSubmittedUserIdsPrisma(
  sessionSince: Date,
): Promise<Set<string>> {
  const rows = await prisma.testAttempt.findMany({
    where: {
      completedAt: { not: null, gte: sessionSince },
      OR: [
        { testTitle: { contains: 'ElevateX', mode: 'insensitive' } },
        { testTitle: { contains: ELEVATEX_EXAM_NAME, mode: 'insensitive' } },
      ],
    },
    select: { userId: true },
    distinct: ['userId'],
    take: 6000,
  });
  return new Set(rows.map((r) => r.userId));
}

export async function buildLiveExamBoardPrisma(
  schedule: ExamScheduleRow,
  preloaded?: { attempts: RollupAttempt[]; students: Awaited<ReturnType<typeof loadAdminStudentsPrisma>> },
): Promise<LiveExamBoard> {
  const students = preloaded?.students ?? (await loadAdminStudentsPrisma());
  const studentById = new Map(students.map((s) => [s.id, s]));

  let matched: RollupAttempt[] = [];
  if (isDsaHardOpenSchedule(schedule)) {
    matched = await loadDsaHardOpenAttemptsAsRollup(schedule);
  } else {
    const { attempts: allAttempts } = preloaded?.attempts
      ? { attempts: preloaded.attempts }
      : await loadAllAttemptsRollupPrisma();

    matched = allAttempts.filter((a) => {
      if (!attemptMatchesSchedule(a, schedule)) return false;
      if (
        attemptInLiveExamSession(
          { created_at: a.created_at, completed_at: a.completed_at },
          schedule,
        )
      ) {
        return true;
      }
      if (!a.completed_at && a.score > 0 && isInProgressStatus(a.status)) {
        return attemptMatchesSchedule(a, schedule);
      }
      return false;
    });

    matched.push(...(await loadFreshScheduleAttemptsPrisma(schedule)));
  }
  const latestByUser = new Map<string, RollupAttempt>();
  for (const a of matched) {
    const prev = latestByUser.get(a.user_id);
    latestByUser.set(a.user_id, prev ? pickBetterAttempt(prev, a) : a);
  }

  const entries: LiveBoardEntry[] = Array.from(latestByUser.values()).map((a) => {
    const student = studentById.get(a.user_id) ?? {
      roll_number: rollNumberFromUser(''),
      full_name: null,
      email: 'Student',
    };
    return toBoardEntry(a, student, 0);
  });
  const ranked = sortLiveBoardEntries(entries);
  const stats = liveBoardStats(ranked);

  return {
    schedule,
    test_title: schedule.title,
    entries: ranked,
    ...stats,
  };
}

export async function buildAllLiveExamBoardsPrisma(
  schedules: ExamScheduleRow[],
): Promise<LiveExamBoard[]> {
  if (!schedules.length) return [];
  const [students, rollup] = await Promise.all([
    loadAdminStudentsPrisma(),
    loadAllAttemptsRollupPrisma(),
  ]);
  return Promise.all(
    schedules.map((s) =>
      buildLiveExamBoardPrisma(s, { attempts: rollup.attempts, students }),
    ),
  );
}

export async function buildAllLiveWritingActivityPrisma(
  schedules: ExamScheduleRow[],
  options?: { sessionSubmittedUserIds?: Set<string> },
): Promise<LiveWritingEntry[]> {
  const boards = await buildAllLiveExamBoardsPrisma(schedules);
  const rows: LiveWritingEntry[] = [];
  const seen = new Set<string>();

  for (const board of boards) {
    for (const entry of board.entries) {
      if (entry.submitted_at) continue;
      if (seen.has(entry.user_id)) continue;
      seen.add(entry.user_id);
      rows.push({
        ...entry,
        schedule_id: board.schedule.id,
        schedule_title: board.schedule.title,
        test_title: board.test_title,
      });
    }
  }

  const cutoff = new Date(Date.now() - 10 * 60 * 1000);
  const activeSessions = await prisma.studentActiveSession.findMany({
    where: { lastHeartbeat: { gte: cutoff } },
    take: 200,
  });

  const elevatexSchedule = schedules.find((s) => isElevateXSchedule(s));
  const sessionSince = elevatexSchedule ? liveSessionSinceWithGrace(elevatexSchedule) : null;
  const elevatexSubmitted = elevatexSchedule
    ? await prisma.testAttempt.findMany({
        where: {
          completedAt: sessionSince
            ? { not: null, gte: sessionSince }
            : { not: null },
          OR: [
            { testTitle: { contains: 'ElevateX', mode: 'insensitive' } },
            { testTitle: { contains: ELEVATEX_EXAM_NAME, mode: 'insensitive' } },
          ],
        },
        select: { userId: true },
        distinct: ['userId'],
        take: 6000,
      })
    : [];
  const submittedUserIds =
    options?.sessionSubmittedUserIds ?? new Set(elevatexSubmitted.map((r) => r.userId));

  const students = await loadAdminStudentsPrisma();
  const studentById = new Map(students.map((s) => [s.id, s]));
  const schedule =
    schedules.find((s) => isElevateXSchedule(s)) ?? schedules[0] ?? null;

  for (const session of activeSessions) {
    if (submittedUserIds.has(session.userId)) continue;
    if (seen.has(session.userId) || !schedule) continue;
    const student = studentById.get(session.userId);
    if (!student) continue;
    seen.add(session.userId);
    rows.push({
      attempt_id: `session-${session.userId}`,
      user_id: session.userId,
      roll_number: student.roll_number,
      student_name: student.full_name?.trim() || student.email,
      score: 0,
      status: 'in_progress',
      submitted_at: null,
      updated_at: session.lastHeartbeat.toISOString(),
      rank: 0,
      schedule_id: schedule.id,
      schedule_title: schedule.title,
      test_title: schedule.title,
    });
  }

  return rows;
}

/** Completed ElevateX attempts for the current session (leaderboard + full report). */
export async function loadElevateXSessionSubmittedEntriesPrisma(
  sessionSince: Date,
  students: Awaited<ReturnType<typeof loadAdminStudentsPrisma>>,
): Promise<LiveBoardEntry[]> {
  const studentById = new Map(students.map((s) => [s.id, s]));
  const rows = await prisma.testAttempt.findMany({
    where: {
      completedAt: { not: null, gte: sessionSince },
      OR: [
        { testTitle: { contains: 'ElevateX', mode: 'insensitive' } },
        { testTitle: { contains: ELEVATEX_EXAM_NAME, mode: 'insensitive' } },
      ],
    },
    orderBy: { completedAt: 'desc' },
    take: 6000,
    select: {
      id: true,
      userId: true,
      status: true,
      completedAt: true,
      createdAt: true,
      percentageScore: true,
      score: true,
      totalScore: true,
      answers: true,
    },
  });

  const byUser = new Map<string, LiveBoardEntry>();
  for (const row of rows) {
    if (byUser.has(row.userId)) continue;
    const student = studentById.get(row.userId) ?? {
      roll_number: rollNumberFromUser(''),
      full_name: null,
      email: 'Student',
    };
    const completed_at = row.completedAt!.toISOString();
    const partial = livePartialScoreFromAttemptRow({
      answers: row.answers,
      percentageScore: row.percentageScore != null ? Number(row.percentageScore) : null,
      score: row.score != null ? Number(row.score) : null,
      totalScore: row.totalScore != null ? Number(row.totalScore) : null,
    });
    const scorecard = parseElevateXScorecardFromAnswers(row.answers);
    const score = scorecard ? scorecard.percentage : partial;
    byUser.set(row.userId, {
      attempt_id: row.id,
      user_id: row.userId,
      roll_number: student.roll_number,
      student_name: student.full_name?.trim() || student.email || 'Student',
      score,
      earned_marks: scorecard?.earnedMarks ?? (row.totalScore != null ? Number(row.totalScore) : null),
      total_marks: scorecard?.totalMarks ?? null,
      status: 'completed',
      submitted_at: completed_at,
      updated_at: completed_at,
      rank: byUser.size + 1,
    });
  }
  return Array.from(byUser.values());
}

/** Ensure submitted students appear on the live board with final scores. */
export function mergeSessionSubmittedIntoLiveBoards(
  boards: LiveExamBoard[],
  submittedEntries: LiveBoardEntry[],
  elevatexSchedule?: ExamScheduleRow | null,
): LiveExamBoard[] {
  if (!submittedEntries.length) return boards;

  const targetBoards = [...boards];
  if (
    elevatexSchedule &&
    !targetBoards.some((b) => isElevateXSchedule(b.schedule))
  ) {
    targetBoards.push({
      schedule: elevatexSchedule,
      test_title: elevatexSchedule.title,
      entries: [],
      submitted_count: 0,
      in_progress_count: 0,
      highest_score: 0,
      top_scorer: null,
    });
  }

  return targetBoards.map((board) => {
    if (!isElevateXSchedule(board.schedule)) return board;

    const entries = [...board.entries];
    const byUser = new Map(entries.map((e) => [e.user_id, e]));

    for (const submitted of submittedEntries) {
      const existing = byUser.get(submitted.user_id);
      if (existing) {
        if (!existing.submitted_at || submitted.score > existing.score) {
          existing.attempt_id = submitted.attempt_id;
          existing.score = Math.max(existing.score, submitted.score);
          existing.submitted_at = submitted.submitted_at;
          existing.status = 'completed';
          existing.updated_at = submitted.updated_at;
        }
        continue;
      }
      entries.push({ ...submitted, rank: entries.length + 1 });
      byUser.set(submitted.user_id, entries[entries.length - 1]!);
    }

    entries.sort((a, b) => {
      if (Boolean(a.submitted_at) !== Boolean(b.submitted_at)) {
        return a.submitted_at ? -1 : 1;
      }
      return b.score - a.score || a.roll_number.localeCompare(b.roll_number);
    });
    entries.forEach((e, i) => {
      e.rank = i + 1;
    });

    const done = entries.filter((e) => e.submitted_at);
    const top = done[0] ?? entries.find((e) => !e.submitted_at) ?? null;

    return {
      ...board,
      entries,
      submitted_count: done.length,
      in_progress_count: entries.length - done.length,
      highest_score: entries.length ? Math.max(...entries.map((e) => e.score)) : 0,
      top_scorer: top
        ? {
            student_name: top.student_name,
            roll_number: top.roll_number,
            score: top.score,
          }
        : null,
    };
  });
}

/** Merge ElevateX autosave rows into live boards so leaderboard updates during the exam. */
export function mergeInProgressIntoLiveBoards(
  boards: LiveExamBoard[],
  inProgress: ElevateXInProgressRow[],
  submittedUserIds?: Set<string>,
  elevatexSchedule?: ExamScheduleRow | null,
): LiveExamBoard[] {
  if (!inProgress.length) return boards;

  const targetBoards = [...boards];
  if (
    elevatexSchedule &&
    !targetBoards.some((b) => isElevateXSchedule(b.schedule))
  ) {
    targetBoards.push({
      schedule: elevatexSchedule,
      test_title: elevatexSchedule.title,
      entries: [],
      submitted_count: 0,
      in_progress_count: 0,
      highest_score: 0,
      top_scorer: null,
    });
  }

  return targetBoards.map((board) => {
    if (!isElevateXSchedule(board.schedule)) return board;

    const entries = [...board.entries];
    const byUser = new Map(entries.map((e) => [e.user_id, e]));

    for (const row of inProgress) {
      if (submittedUserIds?.has(row.user_id)) continue;
      const existing = byUser.get(row.user_id);
      if (existing?.submitted_at) continue;
      if (existing && isCompletedAttemptStatus(existing.status, existing.submitted_at)) {
        continue;
      }
      if (existing) {
        if (!existing.submitted_at) {
          existing.score = Math.max(existing.score, row.partial_score);
          existing.status = 'in_progress';
          existing.updated_at = row.updated_at;
        }
        continue;
      }
      const entry: LiveBoardEntry = {
        attempt_id: row.attempt_id,
        user_id: row.user_id,
        roll_number: row.roll_number,
        student_name: row.student_name,
        score: row.partial_score,
        status: 'in_progress',
        submitted_at: null,
        updated_at: row.updated_at,
        rank: entries.length + 1,
      };
      entries.push(entry);
      byUser.set(row.user_id, entry);
    }

    const ranked = sortLiveBoardEntries(entries);
    const stats = liveBoardStats(ranked);

    return {
      ...board,
      entries: ranked,
      ...stats,
    };
  });
}

export function mergeInProgressIntoWritingNow(
  writing: LiveWritingEntry[],
  inProgress: ElevateXInProgressRow[],
  schedules: ExamScheduleRow[],
  submittedUserIds?: Set<string>,
): LiveWritingEntry[] {
  const schedule =
    schedules.find((s) => isElevateXSchedule(s)) ?? schedules[0] ?? null;
  if (!schedule) return writing;

  const rows = [...writing];
  const seen = new Set(rows.map((r) => r.user_id));

  for (const row of inProgress) {
    if (submittedUserIds?.has(row.user_id)) continue;
    if (seen.has(row.user_id)) {
      const existing = rows.find((r) => r.user_id === row.user_id);
      if (existing?.submitted_at) continue;
      if (existing && !existing.submitted_at) {
        existing.score = Math.max(existing.score, row.partial_score);
        existing.updated_at = row.updated_at;
      }
      continue;
    }
    seen.add(row.user_id);
    rows.push({
      attempt_id: row.attempt_id,
      user_id: row.user_id,
      roll_number: row.roll_number,
      student_name: row.student_name,
      score: row.partial_score,
      status: 'in_progress',
      submitted_at: null,
      updated_at: row.updated_at,
      rank: rows.length + 1,
      schedule_id: schedule.id,
      schedule_title: schedule.title,
      test_title: schedule.title,
    });
  }

  return rows;
}
