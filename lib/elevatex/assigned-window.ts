import { createHash } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { ELEVATEX_EXAM_NAME, isElevateXTestId } from '@/lib/elevatex';
import { ELEVATEX_BUILDER_TEST_TYPE_ID } from '@/lib/exam-builder/elevatex-exam';
import { createSharedTtlCache } from '@/lib/cache/shared-ttl-cache';
import { findRosterMembership, rosterRoll, type RosterMembership } from '@/lib/exams/roster-membership';
import { findOpenLinkMembership } from '@/lib/exams/open-exam-link';
import { findDepartment } from '@/lib/placement/config';
import { rollNumberFromUser } from '@/lib/admin/roll-number';
import { placementDepartmentIdFromBranch } from '@/lib/placement/student-candidate';
import {
  parseElevateXExamConfig,
  resolveElevateXExamConfigForStudent,
} from '@/lib/placement/elevatex-exam-config';
import { encodeElevateXScorecardAnswers, parseElevateXScorecardFromAnswers } from '@/lib/placement/scorecard-payload';
import { sanitizeAnswersForPersist } from '@/lib/exam-v2/sanitize-answers';
import type { PlacementScorecard } from '@/lib/placement/types';
import { cleanOpenLinkAnswers, provisionalOpenLinkScorecard, readOpenLinkAnswers, type OpenLinkAnswerPayload } from '@/lib/placement/open-link-grade';
import { OPEN_LINK_DRAFT_KEY, OPEN_LINK_GRADING_KEY, enqueueOpenLinkGrading } from '@/lib/elevatex/open-link-grading-queue';
import { customPaperForAttempt } from '@/lib/exams/custom-open-paper';
import { openLinkPaperForAttempt } from '@/lib/placement/open-link-paper';
import { normalizePlacementScorecard } from '@/lib/placement/scorecard-payload';
import {
  branchMayRetake,
  beginRetakeAttempt,
  keptRetakeFields,
  retakeBranchesForExam,
} from '@/lib/elevatex/open-link-retake';

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
/** Time allowed after the duration runs out for retries on weak connections. */
export const ELEVATEX_SUBMIT_GRACE_MS = 15 * 60_000;
/** Longest an unfinished attempt stays open after an admin closed its window. */
export const ELEVATEX_MAX_OPEN_MS = 3 * 60 * 60_000;

type ExamConfig = ReturnType<typeof resolveElevateXExamConfigForStudent>;

type ExamContext = {
  schedule: {
    id: string;
    status: string;
    startsAt: Date | null;
    endsAt: Date | null;
    slotNumber: number | null;
    attemptRound: number;
  };
  requestId: string;
  title: string;
  configFor: (departmentId: string) => ExamConfig;
};

export type AssignedElevateX = ExamContext & {
  userId: string;
  rollNumber: string;
  fullName: string;
  college: string | null;
  email: string | null;
  branch: string | null;
  year: string | null;
  departmentId: string;
  membership: RosterMembership;
  attemptId: string;
  windowOpen: boolean;
  /** False only for an open-link join made with the no-camera token. */
  cameraRequired: boolean;
  config: ExamConfig;
  /** Present only on exams that offer a second attempt to some branches. */
  retake?: { firstId: string; secondId: string; active: boolean; allowed: boolean };
};

export type OpenLinkStudentSnapshot = {
  fullName: string;
  rollNumber: string;
  email: string | null;
  branch: string | null;
  year: string | null;
};

function openLinkStudentSnapshot(exam: AssignedElevateX): OpenLinkStudentSnapshot | null {
  if (exam.config.paper !== 'open-link') return null;
  return {
    fullName: exam.fullName,
    rollNumber: exam.rollNumber,
    email: exam.email,
    branch: exam.branch,
    year: exam.year,
  };
}

function candidateFromExam(exam: AssignedElevateX, extra?: Partial<PlacementScorecard['candidate']>): PlacementScorecard['candidate'] {
  return {
    startedAt: extra?.startedAt ?? new Date().toISOString(),
    seed: extra?.seed ?? exam.attemptId,
    technicalFormat: extra?.technicalFormat ?? 'mcq',
    ...extra,
    fullName: exam.fullName,
    hallTicket: exam.rollNumber,
    departmentId: exam.departmentId,
    email: exam.email ?? extra?.email ?? null,
    branch: exam.branch ?? extra?.branch ?? null,
    year: exam.year ?? extra?.year ?? null,
  };
}

const cache = createSharedTtlCache<ExamContext | null>({
  ttlMs: process.env.NODE_ENV === 'test' ? 0 : 5_000,
  maxEntries: 50,
  staleOnErrorMs: 60_000,
});

async function loadContext(scheduleId: string): Promise<ExamContext | null> {
  const s = await prisma.examSchedule.findUnique({ where: { id: scheduleId } });
  if (!s?.facultyExamRequestId || (s.testId && !isElevateXTestId(s.testId))) return null;
  const request = await prisma.facultyExamRequest.findUnique({
    where: { id: s.facultyExamRequestId },
    select: { id: true, title: true, status: true, publishedTestId: true, topic: true },
  });
  if (request?.status !== 'approved' || !isElevateXTestId(request.publishedTestId)) return null;

  let topic = request.topic;
  if (!parseElevateXExamConfig(topic)) {
    const latest = await prisma.facultyExamRequest.findFirst({
      where: {
        testType: ELEVATEX_BUILDER_TEST_TYPE_ID,
        status: 'approved',
        publishedTestId: { not: null },
        // An uploaded open-link paper belongs to its own exam only.
        NOT: { topic: { contains: '"customPaper":' } },
      },
      orderBy: { createdAt: 'desc' },
      select: { topic: true },
    });
    topic = latest?.topic ?? topic;
  }
  const byDept = new Map<string, ExamConfig>();
  return {
    schedule: {
      id: s.id,
      status: s.status,
      startsAt: s.startsAt,
      endsAt: s.endsAt,
      slotNumber: s.slotNumber,
      attemptRound: s.attemptRound ?? 1,
    },
    requestId: request.id,
    title: request.title,
    configFor: (dept) => {
      let cfg = byDept.get(dept);
      if (!cfg) byDept.set(dept, (cfg = resolveElevateXExamConfigForStudent(dept, topic)));
      return cfg;
    },
  };
}

/** One attempt per student for each exam and attempt round, whichever slot they enter through. */
export function elevateXAttemptId(requestId: string, round: number, userId: string): string {
  const h = createHash('sha256').update(`elevatex:${requestId}:${round}:${userId}`).digest('hex');
  const variant = ((parseInt(h[16]!, 16) & 0x3) | 0x8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

function windowIsOpen(s: ExamContext['schedule'], now = Date.now()) {
  return s.status === 'live' && (!s.startsAt || s.startsAt.getTime() <= now) && (!s.endsAt || s.endsAt.getTime() > now);
}

function retakeAttemptId(requestId: string, round: number, userId: string): string {
  return elevateXAttemptId(`${requestId}:retake`, round, userId);
}

/** Resolve this student's exam using roster membership alone. */
export async function resolveAssignedElevateX(
  userId: string,
  scheduleId: string,
  opts: { startRetake?: boolean } = {},
): Promise<AssignedElevateX | null> {
  if (!UUID.test(scheduleId)) return null;
  const ctx = await cache.get(scheduleId.toLowerCase(), () => loadContext(scheduleId));
  if (!ctx) return null;
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { rollNumber: true, email: true, fullName: true, branch: true, college: true, academicYear: true },
  });
  if (user && !rosterRoll(user.rollNumber)) user.rollNumber = rollNumberFromUser(user.email ?? '') || null;
  const loginRoll = rosterRoll(user?.rollNumber);
  if (!user || !loginRoll) return null;
  const openLink = await findOpenLinkMembership(userId, ctx.requestId);
  const membership =
    (await findRosterMembership(user.rollNumber ?? loginRoll, ctx.requestId)) ??
    openLink;
  if (!membership) return null;
  const departmentId = placementDepartmentIdFromBranch(membership.department || user.branch);
  const collegeRoll = openLink?.hallTicket?.trim() ? rosterRoll(openLink.hallTicket) : '';
  const rollNumber = collegeRoll || loginRoll;
  let attemptId = elevateXAttemptId(ctx.requestId, ctx.schedule.attemptRound, userId);
  let config = ctx.configFor(departmentId);
  let retake: AssignedElevateX['retake'];
  if (openLink && config.paper === 'open-link' && retakeBranchesForExam(openLink.examId)) {
    const firstId = attemptId;
    const secondId = retakeAttemptId(ctx.requestId, ctx.schedule.attemptRound, userId);
    const rows = await prisma.testAttempt.findMany({
      where: { id: { in: [firstId, secondId] } },
      select: { id: true, status: true, startedAt: true, createdAt: true, completedAt: true, answers: true },
    });
    const first = rows.find((r) => r.id === firstId);
    const second = rows.find((r) => r.id === secondId);
    let allowed = false;
    if (!second && first && !openLink.closed && windowIsOpen(ctx.schedule)) {
      const answers = asObject(first.answers);
      const done = first.completedAt != null || first.status === 'completed' || first.status === 'submitted';
      const ends = (first.startedAt ?? first.createdAt).getTime() + config.examDurationSec * 1000 + ELEVATEX_SUBMIT_GRACE_MS;
      // A report the server closed early can still be replaced by the student's own submission.
      const settled = done && !(answers.__autoClosed === true && Date.now() <= ends);
      const branch = (asObject(answers.__openLinkStudent).branch as string | null | undefined) || openLink.branch;
      allowed = settled && branchMayRetake(openLink.examId, branch);
    }
    const active = Boolean(second) || (allowed && opts.startRetake === true);
    if (active) attemptId = secondId;
    retake = { firstId, secondId, active, allowed };
  }
  if (config.customPaper) {
    const paper = customPaperForAttempt(config.mcqQuestions, config.programmingProblems, config.customPaper, attemptId);
    config = { ...config, mcqQuestions: paper.mcqs, programmingProblems: paper.programs };
  } else if (config.jumblePerStudent) {
    const paper = openLinkPaperForAttempt(config.mcqQuestions, config.programmingProblems, attemptId);
    config = { ...config, mcqQuestions: paper.mcqs, programmingProblems: paper.programs };
  }
  return {
    ...ctx,
    userId,
    rollNumber,
    fullName: membership.studentName?.trim() || user.fullName?.trim() || rollNumber,
    college: user.college,
    email: openLink?.email?.trim() || null,
    branch: openLink?.branch || membership.department || user.branch,
    year: openLink?.year || membership.year || user.academicYear,
    departmentId,
    membership,
    attemptId,
    windowOpen: !openLink?.closed && windowIsOpen(ctx.schedule),
    cameraRequired: openLink ? openLink.cameraRequired !== false : true,
    config,
    ...(retake ? { retake } : {}),
  };
}

export type ElevateXAttemptState = {
  id: string;
  startedAt: Date;
  completedAt: Date | null;
  completed: boolean;
  autoClosed: boolean;
  answers: Record<string, unknown>;
};

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

export async function findElevateXAttempt(exam: AssignedElevateX): Promise<ElevateXAttemptState | null> {
  const row = await prisma.testAttempt.findUnique({
    where: { id: exam.attemptId },
    select: { id: true, status: true, startedAt: true, createdAt: true, completedAt: true, answers: true },
  });
  if (!row) return null;
  const answers = asObject(row.answers);
  const completed = row.completedAt != null || row.status === 'completed' || row.status === 'submitted';
  return {
    id: row.id,
    startedAt: row.startedAt ?? row.createdAt,
    completedAt: row.completedAt,
    completed,
    autoClosed: completed && answers.__autoClosed === true,
    answers,
  };
}

function deadlineMs(exam: AssignedElevateX, attempt: ElevateXAttemptState) {
  return Math.min(
    attempt.startedAt.getTime() + exam.config.examDurationSec * 1000 + ELEVATEX_SUBMIT_GRACE_MS,
    attempt.startedAt.getTime() + ELEVATEX_MAX_OPEN_MS + ELEVATEX_SUBMIT_GRACE_MS,
  );
}

/** An attempt begun inside the window may still be delivered after it closes. */
export function canFinishElevateX(exam: AssignedElevateX, attempt: ElevateXAttemptState | null, now = Date.now()) {
  if (!attempt) return false;
  if (attempt.completed && !attempt.autoClosed) return false;
  return now <= deadlineMs(exam, attempt);
}

function titleFor(exam: AssignedElevateX, suffix = '') {
  const dept = findDepartment(exam.departmentId)?.name ?? 'Department';
  return `${ELEVATEX_EXAM_NAME} · ${dept}${suffix}`;
}

// PostgreSQL rejects NUL characters inside JSONB.
const json = (v: unknown) =>
  JSON.parse(
    JSON.stringify(v, (_k, val: unknown) => (typeof val === 'string' ? val.replace(/\u0000/g, '') : val)),
  ) as Prisma.InputJsonValue;
const num = (v: unknown, min: number, max: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min;
};
const pct = (v: unknown) => Math.round(num(v, 0, 100) * 100) / 100;

function cleanProctor(raw: unknown) {
  const p = asObject(raw);
  const violations = (Array.isArray(p.violations) ? p.violations : []).slice(-40).map((v) => {
    const o = asObject(v);
    return { type: String(o.type ?? '').slice(0, 60), at: String(o.at ?? '').slice(0, 40) };
  });
  return {
    sessionId: String(p.sessionId ?? '').slice(0, 150),
    violationCount: Math.floor(num(p.violationCount ?? violations.length, 0, 10_000)),
    autoSubmitted: p.autoSubmitted === true,
    submitReason: String(p.submitReason ?? '').slice(0, 40),
    violations,
  };
}

/** Idempotent: concurrent starts land on the same row. */
export async function startElevateXAttempt(exam: AssignedElevateX): Promise<ElevateXAttemptState | null> {
  const existing = await findElevateXAttempt(exam);
  if (existing) {
    const snapshot = openLinkStudentSnapshot(exam);
    if (snapshot && !existing.completed && existing.answers.__openLinkStudent == null) {
      await prisma.testAttempt.updateMany({
        where: { id: existing.id, completedAt: null },
        data: { answers: json({ ...existing.answers, __openLinkStudent: snapshot }) },
      });
      return findElevateXAttempt(exam);
    }
    return existing;
  }
  if (!exam.windowOpen) return existing;
  const now = new Date();
  if (exam.retake) {
    if (exam.retake.active) {
      await beginRetakeAttempt(
        exam.retake.firstId,
        exam.attemptId,
        {
          testTitle: titleFor(exam),
          startedAt: now,
          createdAt: now,
          scheduleId: exam.schedule.id,
          attemptRound: exam.schedule.attemptRound + 1,
        },
        {
          __placement: { globalTimeLeftSec: exam.config.examDurationSec, currentSectionIndex: 0, partialScorePercent: 0 },
          __openLinkStudent: openLinkStudentSnapshot(exam),
          [OPEN_LINK_DRAFT_KEY]: { mcqAnswers: {}, coding: {} },
        },
      );
      return findElevateXAttempt(exam);
    }
    // A request that began before the second attempt started must not recreate the first.
    if (await prisma.testAttempt.findUnique({ where: { id: exam.retake.secondId }, select: { id: true } })) return null;
  }
  await prisma.testAttempt.createMany({
    skipDuplicates: true,
    data: [
      {
        id: exam.attemptId,
        userId: exam.userId,
        testId: null,
        testTitle: titleFor(exam),
        status: 'in_progress',
        startedAt: now,
        score: 0,
        percentageScore: 0,
        timeTaken: 0,
        scheduleId: exam.schedule.id,
        slotNumber: exam.membership.slotNumber ?? exam.schedule.slotNumber,
        attemptRound: exam.schedule.attemptRound,
        answers: json({
          __placement: { globalTimeLeftSec: exam.config.examDurationSec, currentSectionIndex: 0, partialScorePercent: 0 },
          ...(openLinkStudentSnapshot(exam)
            ? { __openLinkStudent: openLinkStudentSnapshot(exam), [OPEN_LINK_DRAFT_KEY]: { mcqAnswers: {}, coding: {} } }
            : {}),
        }),
      },
    ],
  });
  return findElevateXAttempt(exam);
}

const elapsed = (exam: AssignedElevateX, a: ElevateXAttemptState) =>
  Math.floor(num((Date.now() - a.startedAt.getTime()) / 1000, 0, exam.config.examDurationSec));

export async function saveElevateXProgress(
  exam: AssignedElevateX,
  body: { scorePercent?: unknown; currentSectionIndex?: unknown; proctor?: unknown; openLink?: unknown },
): Promise<ElevateXAttemptState | null> {
  const attempt = await findElevateXAttempt(exam);
  if (!attempt || attempt.completed) return attempt;
  if (!canFinishElevateX(exam, attempt)) return attempt;
  let score = pct(body.scorePercent);
  const spent = elapsed(exam, attempt);
  const proctor = cleanProctor(body.proctor);
  const incomingDraft = exam.config.paper === 'open-link' ? readOpenLinkAnswers(body.openLink) : null;
  const draft = incomingDraft
    ? cleanOpenLinkAnswers(exam.config.mcqQuestions, exam.config.programmingProblems, incomingDraft, exam.attemptId, exam.config.customPaper)
    : attempt.answers[OPEN_LINK_DRAFT_KEY];
  let liveMarks: { earnedMarks: number; totalMarks: number; answered: number; programs: number } | null = null;
  if (exam.config.paper === 'open-link') {
    // The browser has no answer key, so the live score comes from the saved answers.
    const live = provisionalOpenLinkScorecard({
      candidate: candidateFromExam(exam),
      questions: exam.config.mcqQuestions,
      problems: exam.config.programmingProblems,
      answers: readOpenLinkAnswers(draft) ?? {},
      startedAt: attempt.startedAt.toISOString(),
      custom: exam.config.customPaper,
    });
    score = pct(live.card.percentage);
    liveMarks = {
      earnedMarks: live.card.earnedMarks,
      totalMarks: live.card.totalMarks,
      answered: Object.keys(live.answers.mcqAnswers).length,
      programs: Object.keys(live.answers.coding).length,
    };
  }
  await prisma.testAttempt.updateMany({
    where: { id: attempt.id, completedAt: null, status: 'in_progress' },
    data: {
      score,
      percentageScore: score,
      timeTaken: spent,
      proctorFlags: proctor.violationCount,
      proctorMetadata: { proctor_session_id: proctor.sessionId || null, proctor_violations: proctor.violationCount },
      answers: json({
        ...keptRetakeFields(attempt.answers),
        __placement: {
          globalTimeLeftSec: Math.max(0, exam.config.examDurationSec - spent),
          currentSectionIndex: Math.floor(num(body.currentSectionIndex, 0, 20)),
          partialScorePercent: score,
          ...(liveMarks ?? {}),
        },
        __proctor: proctor,
        ...(openLinkStudentSnapshot(exam) ? { __openLinkStudent: openLinkStudentSnapshot(exam) } : {}),
        ...(draft ? { [OPEN_LINK_DRAFT_KEY]: draft } : {}),
      }),
    },
  });
  return attempt;
}

export type SubmitOutcome =
  | { ok: true; attemptId: string; alreadyCompleted: boolean }
  | { ok: false; status: number; error: string };

export async function submitElevateXAttempt(
  exam: AssignedElevateX,
  body: { answers?: unknown; reason?: unknown },
): Promise<SubmitOutcome> {
  const incoming = asObject(body.answers);
  let card = parseElevateXScorecardFromAnswers(incoming);
  let pendingGrading: OpenLinkAnswerPayload | null = null;
  if (exam.config.paper === 'open-link') {
    const given =
      readOpenLinkAnswers(incoming.__openLink) ??
      readOpenLinkAnswers((await findElevateXAttempt(exam))?.answers[OPEN_LINK_DRAFT_KEY]);
    // Open-link marks always come from the server, never from the browser's scorecard.
    const { customPaper: _ignored, ...claimed } = card?.candidate ?? ({} as PlacementScorecard['candidate']);
    const graded = provisionalOpenLinkScorecard({
      candidate: {
        ...candidateFromExam(exam, claimed),
        seed: exam.attemptId,
        examName: exam.title,
        openLinkPaper: true,
      },
      questions: exam.config.mcqQuestions,
      problems: exam.config.programmingProblems,
      answers: given ?? {},
      startedAt: new Date().toISOString(),
      custom: exam.config.customPaper,
    });
    card = graded.card;
    if (graded.needsGrading) pendingGrading = graded.answers;
  }
  if (!card || !Array.isArray(card.sections) || !card.candidate || typeof card.percentage !== 'number') {
    return { ok: false, status: 400, error: 'Your answers could not be read. Please try submitting again.' };
  }
  card = normalizePlacementScorecard(card);
  const attempt = (await findElevateXAttempt(exam)) ?? (await startElevateXAttempt(exam));
  if (!attempt) return { ok: false, status: 409, error: 'This examination has closed.' };
  if (attempt.completed && !canFinishElevateX(exam, attempt)) {
    return { ok: true, attemptId: attempt.id, alreadyCompleted: true };
  }
  if (!exam.windowOpen && !canFinishElevateX(exam, attempt)) {
    return { ok: false, status: 409, error: 'The time allowed to submit this examination has passed.' };
  }

  const proctor = cleanProctor(incoming.__proctor);
  const spent = elapsed(exam, attempt);
  const now = new Date();
  const score = pct(card.percentage);
  const scorecard: PlacementScorecard = {
    ...card,
    percentage: score,
    startedAt: attempt.startedAt.toISOString(),
    completedAt: now.toISOString(),
    totalElapsedSec: spent,
    candidate: {
      ...candidateFromExam(exam, card.candidate),
      scheduleId: exam.schedule.id,
      startedAt: attempt.startedAt.toISOString(),
    },
  };
  const studentSnapshot = openLinkStudentSnapshot(exam);
  const suffix = proctor.autoSubmitted ? ' (auto-submit)' : body.reason === 'timeout' ? ' (time up)' : '';
  const where: Prisma.TestAttemptWhereInput = attempt.autoClosed
    ? { id: attempt.id, answers: { path: ['__autoClosed'], equals: true } }
    : { id: attempt.id, completedAt: null };
  const answers = sanitizeAnswersForPersist({
    ...encodeElevateXScorecardAnswers(scorecard, { __proctor: proctor }),
    ...(studentSnapshot ? { __openLinkStudent: studentSnapshot } : {}),
    ...(pendingGrading ? { [OPEN_LINK_GRADING_KEY]: pendingGrading } : {}),
  });
  const data = {
      testTitle: titleFor(exam, suffix),
      status: 'completed',
      completedAt: now,
      score,
      percentageScore: score,
      totalScore: num(card.earnedMarks, 0, 100_000),
      timeTaken: spent,
      proctorFlags: proctor.violationCount,
      proctorMetadata: {
        proctor_session_id: proctor.sessionId || null,
        proctor_violations: proctor.violationCount,
        proctor_auto_submit: proctor.autoSubmitted,
      },
  };
  const updated = await prisma.testAttempt.updateMany({
    where,
    data: { ...data, answers: json({ ...answers, ...keptRetakeFields(attempt.answers) }) },
  });
  if (pendingGrading && updated.count > 0) enqueueOpenLinkGrading(attempt.id);
  return { ok: true, attemptId: attempt.id, alreadyCompleted: updated.count === 0 };
}

/** The attempt this student is still writing, even if its entry window has since closed. */
export async function findResumableElevateX(userId: string) {
  const rows = await prisma.testAttempt.findMany({
    where: {
      userId,
      status: 'in_progress',
      completedAt: null,
      scheduleId: { not: null },
      startedAt: { gte: new Date(Date.now() - ELEVATEX_MAX_OPEN_MS - ELEVATEX_SUBMIT_GRACE_MS) },
    },
    orderBy: { startedAt: 'desc' },
    take: 3,
    select: { id: true, scheduleId: true },
  });
  for (const row of rows) {
    if (!row.scheduleId || row.id[14] !== '5') continue;
    const exam = await resolveAssignedElevateX(userId, row.scheduleId);
    if (!exam || exam.attemptId !== row.id) continue;
    const attempt = await findElevateXAttempt(exam);
    if (attempt && canFinishElevateX(exam, attempt)) return { exam, deadline: new Date(deadlineMs(exam, attempt)) };
  }
  return null;
}