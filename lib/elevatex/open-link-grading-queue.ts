import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { storedOpenLinkPaper } from '@/lib/elevatex/open-link-stored-paper';
import { withOpenLinkMeta } from '@/lib/placement/open-link-report';
import { gradeOpenLinkAttempt, readOpenLinkAnswers } from '@/lib/placement/open-link-grade';
import { normalizePlacementScorecard, parseElevateXScorecardFromAnswers } from '@/lib/placement/scorecard-payload';
import type { PlacementScorecard } from '@/lib/placement/types';

/**
 * Submitted code is graded after the submission is stored, so a busy code runner
 * can never block or lose a student's submission.
 */

export const OPEN_LINK_GRADING_KEY = '__openLinkGrading';
/** Answers autosaved while the student is writing. */
export const OPEN_LINK_DRAFT_KEY = '__openLinkDraft';

// Leaves most of the runner free for students who are still writing.
const CONCURRENT_ATTEMPTS = 4;
// A long backlog usually means the exam is over, so half of the runner may be used.
const BACKLOG = 20;
const BACKLOG_ATTEMPTS = Math.max(
  CONCURRENT_ATTEMPTS,
  Math.min(16, Math.floor((Number(process.env.CODING_MAX_CONCURRENCY) || 16) / 2)),
);
const SWEEP_EVERY_MS = 5 * 60_000;
const SWEEP_LOOKBACK_MS = 3 * 24 * 60 * 60_000;

type QueueState = {
  queued: Set<string>;
  waiting: string[];
  active: number;
  retries?: Map<string, number>;
  sweeping?: boolean;
};
// A busy runner usually recovers once the rush of submissions is over.
const RETRY_DELAYS_MS = [60_000, 5 * 60_000, 15 * 60_000];
const store = globalThis as typeof globalThis & { __openLinkGrading?: QueueState };
const state: QueueState = (store.__openLinkGrading ??= { queued: new Set(), waiting: [], active: 0 });

export async function gradePendingOpenLinkAttempt(attemptId: string): Promise<PlacementScorecard | null> {
  const row = await prisma.testAttempt.findUnique({
    where: { id: attemptId },
    select: { id: true, answers: true, scheduleId: true, startedAt: true, completedAt: true },
  });
  if (!row?.scheduleId || !row.answers || typeof row.answers !== 'object' || Array.isArray(row.answers)) return null;
  const stored = row.answers as Record<string, unknown>;
  const previous = parseElevateXScorecardFromAnswers(stored);
  const answers = readOpenLinkAnswers(stored[OPEN_LINK_GRADING_KEY]);
  if (!previous || !answers) return previous;

  const schedule = await prisma.examSchedule.findUnique({
    where: { id: row.scheduleId },
    select: { facultyExamRequestId: true },
  });
  const request = schedule?.facultyExamRequestId
    ? await prisma.facultyExamRequest.findUnique({
        where: { id: schedule.facultyExamRequestId },
        select: { topic: true },
      })
    : null;
  const config = storedOpenLinkPaper(request?.topic);
  if (!config) return previous;
  const paper = config.forAttempt(row.id);

  const graded = await gradeOpenLinkAttempt({
    candidate: { ...previous.candidate, seed: row.id },
    questions: paper.mcqs,
    problems: paper.programs,
    answers,
    startedAt: previous.startedAt,
    completedAt: previous.completedAt,
    custom: config.custom,
  });
  const scorecard = normalizePlacementScorecard({
    ...withOpenLinkMeta(graded, previous.openLinkMeta),
    totalElapsedSec: previous.totalElapsedSec,
    candidate: { ...previous.candidate, examTotalMarks: graded.totalMarks },
  });
  const { [OPEN_LINK_GRADING_KEY]: _done, ...rest } = stored;
  await prisma.testAttempt.updateMany({
    where: { id: row.id, completedAt: row.completedAt },
    data: {
      score: scorecard.percentage,
      percentageScore: scorecard.percentage,
      totalScore: scorecard.earnedMarks,
      answers: JSON.parse(JSON.stringify({ ...rest, scorecard })) as Prisma.InputJsonValue,
    },
  });
  return scorecard;
}

function pump() {
  const limit = state.waiting.length > BACKLOG ? BACKLOG_ATTEMPTS : CONCURRENT_ATTEMPTS;
  while (state.active < limit && state.waiting.length) {
    const id = state.waiting.shift()!;
    state.active += 1;
    const retries = (state.retries ??= new Map());
    gradePendingOpenLinkAttempt(id)
      .then(() => retries.delete(id))
      .catch((err) => {
        // The attempt stays pending and the periodic sweep picks it up again.
        console.warn('[open-link grading] deferred:', err instanceof Error ? err.message : err);
        const tried = retries.get(id) ?? 0;
        const delay = RETRY_DELAYS_MS[tried];
        if (delay == null || process.env.NODE_ENV === 'test') {
          retries.delete(id);
          return;
        }
        retries.set(id, tried + 1);
        setTimeout(() => enqueueOpenLinkGrading(id), delay).unref?.();
      })
      .finally(() => {
        state.active -= 1;
        state.queued.delete(id);
        pump();
      });
  }
}

export function enqueueOpenLinkGrading(attemptId: string): void {
  if (state.queued.has(attemptId)) return;
  state.queued.add(attemptId);
  state.waiting.push(attemptId);
  pump();
}

/** Queue submissions whose programs were never graded, for example after a restart. */
export async function resumePendingOpenLinkGrading(): Promise<number> {
  const rows = await prisma.testAttempt.findMany({
    where: {
      completedAt: { gte: new Date(Date.now() - SWEEP_LOOKBACK_MS) },
      answers: { path: ['scorecard', 'gradingPending'], equals: true },
    },
    orderBy: { completedAt: 'asc' },
    select: { id: true },
    take: 5000,
  });
  const fresh = rows.filter((row) => !state.queued.has(row.id) && !state.retries?.has(row.id));
  for (const row of fresh) enqueueOpenLinkGrading(row.id);
  return fresh.length;
}

export function startOpenLinkGradingSweep(): void {
  if (state.sweeping) return;
  state.sweeping = true;
  const warn = (err: unknown) =>
    console.warn('[open-link grading] sweep failed:', err instanceof Error ? err.message : err);
  const sweep = () => {
    void resumePendingOpenLinkGrading().catch(warn);
    void import('@/lib/elevatex/open-link-recovery').then((m) => m.closeExpiredOpenLinkAttempts()).catch(warn);
  };
  setTimeout(sweep, 15_000).unref?.();
  setInterval(sweep, SWEEP_EVERY_MS).unref?.();
}

export function isOpenLinkGradingQueued(attemptId: string): boolean {
  return state.queued.has(attemptId);
}

// Loaded by the exam routes and by the admin results pages.
if (process.env.NODE_ENV === 'production') startOpenLinkGradingSweep();
