import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { ELEVATEX_TEST_ID } from '@/lib/elevatex';
import { outputsMatch, type ProgrammingProblem } from '@/lib/coding/sample-problems';
import {
  OPEN_LINK_DRAFT_KEY,
  OPEN_LINK_GRADING_KEY,
  enqueueOpenLinkGrading,
} from '@/lib/elevatex/open-link-grading-queue';
import { storedOpenLinkPaper, type StoredOpenLinkPaper } from '@/lib/elevatex/open-link-stored-paper';
import { isStarterCode, provisionalOpenLinkScorecard, readOpenLinkAnswers } from '@/lib/placement/open-link-grade';
import { withOpenLinkMeta } from '@/lib/placement/open-link-report';
import {
  encodeElevateXScorecardAnswers,
  normalizePlacementScorecard,
  parseElevateXScorecardFromAnswers,
} from '@/lib/placement/scorecard-payload';
import { placementDepartmentIdFromBranch } from '@/lib/placement/student-candidate';
import type {
  OpenLinkReportMeta,
  PlacementCandidate,
  PlacementCodingSubmission,
  PlacementMcqAnswerMap,
  PlacementScorecard,
} from '@/lib/placement/types';
import type { Question } from '@/lib/types';

/** What the attempt held before its report was rebuilt. */
export const OPEN_LINK_ORIGINAL_KEY = '__openLinkOriginal';
const GRACE_MS = 15 * 60_000;

const json = (v: unknown) =>
  JSON.parse(
    JSON.stringify(v, (_k, val: unknown) => (typeof val === 'string' ? val.replace(/\u0000/g, '') : val)),
  ) as Prisma.InputJsonValue;
const asObject = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

const attemptSelect = {
  id: true,
  userId: true,
  testTitle: true,
  status: true,
  answers: true,
  scheduleId: true,
  startedAt: true,
  createdAt: true,
  completedAt: true,
  timeTaken: true,
  score: true,
  percentageScore: true,
  totalScore: true,
} satisfies Prisma.TestAttemptSelect;
type AttemptRow = Prisma.TestAttemptGetPayload<{ select: typeof attemptSelect }>;

type ExamPaper = { examId: string | null; title: string; paper: StoredOpenLinkPaper };

export async function openLinkPaperForSchedule(scheduleId: string | null | undefined): Promise<ExamPaper | null> {
  if (!scheduleId) return null;
  const schedule = await prisma.examSchedule.findUnique({
    where: { id: scheduleId },
    select: { facultyExamRequestId: true, title: true },
  });
  if (!schedule?.facultyExamRequestId) return null;
  const request = await prisma.facultyExamRequest.findUnique({
    where: { id: schedule.facultyExamRequestId },
    select: { topic: true, title: true },
  });
  const paper = storedOpenLinkPaper(request?.topic);
  if (!paper) return null;
  const exam = await prisma.exam.findFirst({
    where: { facultyExamRequestId: schedule.facultyExamRequestId },
    select: { id: true, title: true },
  });
  return { examId: exam?.id ?? null, title: (exam?.title || request?.title || schedule.title || 'Open link examination').replace(/\s*·\s*[a-z0-9]{8}$/, ''), paper };
}

type Entry = { userId: string | null; rollNumber: string; fullName: string | null; email: string | null; branch: string; year: string };

async function candidateFor(row: AttemptRow, ctx: ExamPaper, entry?: Entry | null): Promise<PlacementCandidate> {
  const snap = asObject(asObject(row.answers).__openLinkStudent) as Partial<Record<string, string | null>>;
  let e = entry;
  if (e === undefined && !snap.rollNumber && ctx.examId) {
    e = await prisma.examOpenLinkEntry.findFirst({ where: { examId: ctx.examId, userId: row.userId } });
  }
  const user =
    snap.fullName || e?.fullName
      ? null
      : await prisma.user.findUnique({ where: { id: row.userId }, select: { fullName: true, rollNumber: true, branch: true, academicYear: true } });
  const roll = snap.rollNumber || e?.rollNumber || user?.rollNumber || '';
  const branch = snap.branch || e?.branch || user?.branch || null;
  return {
    fullName: snap.fullName || e?.fullName || user?.fullName || roll || 'Student',
    hallTicket: roll,
    email: snap.email || e?.email || null,
    branch,
    year: snap.year || e?.year || user?.academicYear || null,
    departmentId: placementDepartmentIdFromBranch(branch),
    examName: ctx.title,
    startedAt: (row.startedAt ?? row.createdAt).toISOString(),
    scheduleId: row.scheduleId ?? undefined,
    attemptId: row.id,
    seed: row.id,
    technicalFormat: 'mcq',
    openLinkPaper: true,
  };
}

type Run = { language: string; sourceCode: string; stdin: string | null; stdout: string | null; status: string; createdAt: Date };

const normInput = (s: string | null | undefined) => String(s ?? '').trim().split(/\s+/).join(' ');

/** Match runs to programs by their sample input and keep each program's best, latest run. */
export function recoverProgramsFromRuns(problems: ProgrammingProblem[], runs: Run[]): Record<string, PlacementCodingSubmission> {
  const byInput = new Map<string, { problem: ProgrammingProblem; expected: string } | null>();
  const add = (input: string | undefined, problem: ProgrammingProblem, expected: string) => {
    const key = normInput(input);
    if (!key) return;
    const seen = byInput.get(key);
    // An input shared by two programs cannot identify either.
    if (seen === undefined) byInput.set(key, { problem, expected });
    else if (seen && seen.problem.id !== problem.id) byInput.set(key, null);
  };
  // Only the sample input identifies a program reliably; short custom inputs are ambiguous.
  for (const p of problems) add(p.sampleInput ?? p.testCases[0]?.input, p, p.sampleOutput ?? p.testCases[0]?.expectedOutput ?? '');
  const best = new Map<string, { run: Run; rank: number }>();
  for (const run of runs) {
    const hit = byInput.get(normInput(run.stdin));
    const code = run.sourceCode?.trim();
    if (!hit || !code || isStarterCode(code)) continue;
    if (hit.problem.starterCode && normInput(hit.problem.starterCode) === normInput(code)) continue;
    const ok = run.status === 'accepted';
    const rank = ok && hit.expected && outputsMatch(run.stdout ?? '', hit.expected) ? 2 : ok ? 1 : 0;
    const prev = best.get(hit.problem.id);
    if (!prev || rank > prev.rank || (rank === prev.rank && run.createdAt >= prev.run.createdAt)) {
      best.set(hit.problem.id, { run, rank });
    }
  }
  const out: Record<string, PlacementCodingSubmission> = {};
  for (const p of problems) {
    const hit = best.get(p.id);
    if (!hit) continue;
    out[p.id] = {
      problemId: p.id,
      language: hit.run.language as PlacementCodingSubmission['language'],
      sourceCode: hit.run.sourceCode,
      passedCases: 0,
      totalCases: p.testCases.length,
      lastRunAt: hit.run.createdAt.toISOString(),
    };
  }
  return out;
}

async function runsFor(row: AttemptRow, until: Date, durationSec: number): Promise<Run[]> {
  const from = row.startedAt ?? row.createdAt;
  const limit = Math.min(until.getTime() + 60_000, from.getTime() + durationSec * 1000 + GRACE_MS);
  return prisma.codingSubmission.findMany({
    where: { userId: row.userId, createdAt: { gte: from, lte: new Date(limit) } },
    orderBy: { createdAt: 'asc' },
    take: 2000,
    select: { language: true, sourceCode: true, stdin: true, stdout: true, status: true, createdAt: true },
  });
}

/** Turn saved MCQ reviews back into answers for the same paper. */
function answersFromReviews(questions: Question[], reviews: NonNullable<PlacementScorecard['mcqReviews']>): PlacementMcqAnswerMap | null {
  if (reviews.length !== questions.length) return null;
  const out: PlacementMcqAnswerMap = {};
  for (let i = 0; i < questions.length; i += 1) {
    const q = questions[i]!;
    const r = reviews[i]!;
    if (r.question !== q.question_text) return null;
    if (r.studentAnswer) out[q.id] = r.studentAnswer;
  }
  return out;
}

type Built = { card: PlacementScorecard; answers: Record<string, unknown>; needsGrading: boolean; recovered: number };

async function rebuild(row: AttemptRow, ctx: ExamPaper, opts: { closing: boolean; entry?: Entry | null }): Promise<Built> {
  const stored = asObject(row.answers);
  const previous = parseElevateXScorecardFromAnswers(stored);
  const paper = ctx.paper.forAttempt(row.id);
  const started = row.startedAt ?? row.createdAt;
  const closedAt = row.completedAt ?? new Date();
  const completed = new Date(Math.min(closedAt.getTime(), started.getTime() + ctx.paper.durationSec * 1000));
  const draft = readOpenLinkAnswers(stored[OPEN_LINK_DRAFT_KEY]);
  const meta: OpenLinkReportMeta = {};
  let mcqAnswers: PlacementMcqAnswerMap = draft?.mcqAnswers ?? {};
  let coding: Record<string, PlacementCodingSubmission> = draft?.coding ?? {};
  let recovered = 0;

  const candidate = previous?.candidate
    ? { ...previous.candidate, seed: row.id, examName: ctx.title, openLinkPaper: true }
    : await candidateFor(row, ctx, opts.entry);
  const base = {
    candidate,
    questions: paper.mcqs,
    problems: paper.programs,
    startedAt: started.toISOString(),
    completedAt: previous?.completedAt ?? completed.toISOString(),
    custom: ctx.paper.custom,
  };

  const recorded = Number(row.percentageScore ?? row.score ?? 0) || 0;
  // Attempts begun before autosaving existed hold only a score.
  const legacy = opts.closing && !draft && recorded > 0;
  if (opts.closing) meta.closedByServer = true;
  if (!opts.closing || legacy) {
    meta.historyChecked = true;
    coding = recoverProgramsFromRuns(paper.programs, await runsFor(row, closedAt, ctx.paper.durationSec));
    recovered = Object.keys(coding).length;
    if (recovered) meta.recoveredCode = true;
    const oldMcq = previous?.sections.find((s) => s.sectionId === 'technical');
    const fromReviews = previous?.mcqReviews?.length ? answersFromReviews(paper.mcqs, previous.mcqReviews) : null;
    const check = fromReviews ? provisionalOpenLinkScorecard({ ...base, answers: { mcqAnswers: fromReviews } }).card : null;
    if (fromReviews && check && (!oldMcq || Math.abs((check.sections[0]?.earned ?? 0) - oldMcq.earned) < 0.01)) {
      mcqAnswers = fromReviews;
    } else {
      mcqAnswers = {};
      meta.mcqAnswersMissing = true;
      if (oldMcq) meta.keptMcqSection = oldMcq;
      else meta.keptPercentage = Number(previous?.percentage ?? row.percentageScore ?? row.score ?? 0) || 0;
    }
  }

  const built = provisionalOpenLinkScorecard({ ...base, answers: { mcqAnswers, coding } });
  const elapsed = previous?.totalElapsedSec ?? Math.max(0, Math.round((completed.getTime() - started.getTime()) / 1000));
  const card = normalizePlacementScorecard({
    ...withOpenLinkMeta(built.card, meta),
    totalElapsedSec: !previous && row.timeTaken ? Math.min(row.timeTaken, ctx.paper.durationSec) : elapsed,
  });
  const { [OPEN_LINK_DRAFT_KEY]: _draft, ...rest } = stored;
  const answers: Record<string, unknown> = {
    ...rest,
    ...encodeElevateXScorecardAnswers(card),
    ...(built.needsGrading ? { [OPEN_LINK_GRADING_KEY]: built.answers } : {}),
  };
  if (opts.closing) answers.__autoClosed = true;
  if (!opts.closing || legacy) {
    answers[OPEN_LINK_ORIGINAL_KEY] = {
      at: new Date().toISOString(),
      score: row.score == null ? null : Number(row.score),
      percentageScore: row.percentageScore == null ? null : Number(row.percentageScore),
      totalScore: row.totalScore == null ? null : Number(row.totalScore),
      answers: stored,
    };
  }
  return { card, answers, needsGrading: built.needsGrading, recovered };
}

async function save(row: AttemptRow, built: Built, closing: boolean, grade = true): Promise<boolean> {
  const where = { id: row.id, completedAt: row.completedAt };
  const data = {
      ...(closing
        ? { status: 'completed', completedAt: new Date(), testTitle: `${(row.testTitle ?? 'ElevateX').replace(/ \(time up\)$/, '')} (time up)` }
        : {}),
      score: built.card.percentage,
      percentageScore: built.card.percentage,
      totalScore: built.card.earnedMarks,
  };
  const done = await prisma.testAttempt.updateMany({ where, data: { ...data, answers: json(built.answers) } });
  if (done.count && built.needsGrading && grade) enqueueOpenLinkGrading(row.id);
  return done.count > 0;
}

/**
 * Close an open-link attempt the browser never submitted, with a full report from the autosaved answers.
 * Returns null when the attempt does not belong to an open-link exam.
 */
export async function closeOpenLinkAttempt(attemptId: string, cache?: Map<string, ExamPaper | null>): Promise<boolean | null> {
  const row = await prisma.testAttempt.findUnique({ where: { id: attemptId }, select: attemptSelect });
  if (!row?.scheduleId) return null;
  let ctx = cache?.get(row.scheduleId);
  if (ctx === undefined) {
    ctx = await openLinkPaperForSchedule(row.scheduleId);
    cache?.set(row.scheduleId, ctx);
  }
  if (!ctx) return null;
  if (row.completedAt) return false;
  if (parseElevateXScorecardFromAnswers(row.answers)) return null;
  return save(row, await rebuild(row, ctx, { closing: true }), true);
}

/** Close open-link attempts whose time, including the grace period, is over. */
export async function closeExpiredOpenLinkAttempts(now = Date.now()): Promise<number> {
  const exams = await prisma.exam.findMany({
    where: { openLinkToken: { not: null }, publishedTestId: ELEVATEX_TEST_ID, endTime: { gte: new Date(now - 3 * 86_400_000) } },
    select: { facultyExamRequestId: true },
    take: 50,
  });
  const requestIds = exams.map((e) => e.facultyExamRequestId).filter((id): id is string => Boolean(id));
  if (!requestIds.length) return 0;
  const schedules = await prisma.examSchedule.findMany({ where: { facultyExamRequestId: { in: requestIds } }, select: { id: true } });
  if (!schedules.length) return 0;
  const open = await prisma.testAttempt.findMany({
    where: { scheduleId: { in: schedules.map((s) => s.id) }, completedAt: null, status: 'in_progress' },
    select: { id: true, scheduleId: true, startedAt: true, createdAt: true },
    take: 3000,
  });
  const cache = new Map<string, ExamPaper | null>();
  let closed = 0;
  for (const row of open) {
    if (!row.scheduleId) continue;
    let ctx = cache.get(row.scheduleId);
    if (ctx === undefined) cache.set(row.scheduleId, (ctx = await openLinkPaperForSchedule(row.scheduleId)));
    if (!ctx) continue;
    if (now <= (row.startedAt ?? row.createdAt).getTime() + ctx.paper.durationSec * 1000 + GRACE_MS) continue;
    if (await closeOpenLinkAttempt(row.id, cache)) closed += 1;
  }
  return closed;
}

function needsRecovery(row: AttemptRow): boolean {
  const stored = asObject(row.answers);
  if (!row.completedAt || stored[OPEN_LINK_ORIGINAL_KEY] || stored[OPEN_LINK_GRADING_KEY]) return false;
  const card = parseElevateXScorecardFromAnswers(stored);
  if (!card) return true;
  if (card.openLinkMeta || card.gradingPending) return false;
  return !(card.problemResults ?? []).some((p) => p.sourceCode?.trim());
}

/** Full report for one finished open-link attempt that has none. Null for other exams. */
export async function ensureOpenLinkReport(attemptId: string): Promise<{ card: PlacementScorecard } | { open: true } | null> {
  const row = await prisma.testAttempt.findUnique({ where: { id: attemptId }, select: attemptSelect });
  if (!row?.scheduleId) return null;
  const ctx = await openLinkPaperForSchedule(row.scheduleId);
  if (!ctx) return null;
  if (!row.completedAt) return { open: true };
  const existing = parseElevateXScorecardFromAnswers(row.answers);
  if (existing) return { card: existing };
  const built = await rebuild(row, ctx, { closing: false });
  await save(row, built, false);
  return { card: built.card };
}

/** Add programs from the run history to finished attempts of an exam whose submissions held no code. */
export async function recoverOpenLinkExam(examId: string, opts: { dryRun?: boolean; deferGrading?: boolean } = {}) {
  const exam = await prisma.exam.findUnique({ where: { id: examId }, select: { id: true, facultyExamRequestId: true } });
  const result = { attempts: 0, rebuilt: 0, withCode: 0, programs: 0, mcqKept: 0, mcqMissing: 0, skipped: 0 };
  if (!exam?.facultyExamRequestId) return result;
  const schedules = await prisma.examSchedule.findMany({ where: { facultyExamRequestId: exam.facultyExamRequestId }, select: { id: true } });
  const entries = await prisma.examOpenLinkEntry.findMany({ where: { examId } });
  const entryByUser = new Map(entries.map((e) => [e.userId, e as Entry]));
  for (const s of schedules) {
    const ctx = await openLinkPaperForSchedule(s.id);
    if (!ctx) continue;
    const ids = await prisma.testAttempt.findMany({ where: { scheduleId: s.id }, select: { id: true } });
    for (const { id } of ids) {
      const row = await prisma.testAttempt.findUnique({ where: { id }, select: attemptSelect });
      if (!row) continue;
      result.attempts += 1;
      if (!needsRecovery(row)) {
        result.skipped += 1;
        continue;
      }
      const built = await rebuild(row, ctx, { closing: false, entry: entryByUser.get(row.userId) ?? null });
      if (!opts.dryRun && !(await save(row, built, false, !opts.deferGrading))) {
        result.skipped += 1;
        continue;
      }
      result.rebuilt += 1;
      result.programs += built.recovered;
      if (built.recovered) result.withCode += 1;
      if (built.card.openLinkMeta?.mcqAnswersMissing) result.mcqMissing += 1;
      else result.mcqKept += 1;
    }
  }
  return result;
}
