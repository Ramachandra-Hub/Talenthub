import { prisma } from '@/lib/prisma';
import { ELEVATEX_TEST_ID } from '@/lib/elevatex';
import { enqueueOpenLinkGrading } from '@/lib/elevatex/open-link-grading-queue';
import { retakeOf } from '@/lib/elevatex/open-link-retake';
import { closeExpiredOpenLinkAttempts } from '@/lib/elevatex/open-link-recovery';
import { storedOpenLinkPaper } from '@/lib/elevatex/open-link-stored-paper';
import { parseElevateXScorecardFromAnswers } from '@/lib/placement/scorecard-payload';

export type OpenLinkReportExam = {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
  state: 'scheduled' | 'live' | 'ended';
  joined: number;
  submitted: number;
  mcqCount: number;
  programCount: number;
};

export type OpenLinkReportStatus = 'submitted' | 'time-up' | 'auto-submitted' | 'closed-by-server' | 'writing' | 'not-started';

export type OpenLinkReportRow = {
  id: string;
  userId: string | null;
  attemptId: string | null;
  fullName: string;
  rollNumber: string;
  email: string;
  branch: string;
  year: string;
  cameraRequired: boolean | null;
  status: OpenLinkReportStatus;
  startedAt: string | null;
  submittedAt: string | null;
  mcqMarks: number | null;
  mcqMax: number | null;
  codingMarks: number | null;
  codingMax: number | null;
  programsAttempted: number | null;
  earnedMarks: number | null;
  totalMarks: number | null;
  percentage: number | null;
  gradingPending: boolean;
  /** 2 when this is the student's second attempt. */
  attemptNumber?: number;
  /** Progress of an unfinished attempt. Only the live dashboard asks for it. */
  live?: { percentage: number; earnedMarks: number; totalMarks: number | null; answered: number; programs: number };
};

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const examSelect = {
  id: true,
  title: true,
  status: true,
  startTime: true,
  endTime: true,
  openLinkEnabled: true,
  facultyExamRequestId: true,
  _count: { select: { openLinkEntries: true } },
} as const;

export async function listOpenLinkReportExams(): Promise<OpenLinkReportExam[]> {
  await closeExpiredOpenLinkAttempts().catch(() => undefined);
  const exams = await prisma.exam.findMany({
    where: {
      publishedTestId: ELEVATEX_TEST_ID,
      facultyExamRequestId: { not: null },
      OR: [{ openLinkEnabled: true }, { openLinkToken: { not: null } }],
    },
    orderBy: { startTime: 'desc' },
    take: 200,
    select: examSelect,
  });
  const requestIds = exams.map((e) => e.facultyExamRequestId!);
  if (!requestIds.length) return [];
  const [requests, schedules] = await Promise.all([
    prisma.facultyExamRequest.findMany({ where: { id: { in: requestIds } }, select: { id: true, topic: true } }),
    prisma.examSchedule.findMany({ where: { facultyExamRequestId: { in: requestIds } }, select: { id: true, facultyExamRequestId: true } }),
  ]);
  const counts = schedules.length
    ? await prisma.testAttempt.groupBy({
        by: ['scheduleId'],
        where: { scheduleId: { in: schedules.map((s) => s.id) }, completedAt: { not: null } },
        _count: { _all: true },
      })
    : [];
  const requestOf = new Map(schedules.map((s) => [s.id, s.facultyExamRequestId]));
  const submitted = new Map<string, number>();
  for (const c of counts) {
    const req = c.scheduleId ? requestOf.get(c.scheduleId) : null;
    if (req) submitted.set(req, (submitted.get(req) ?? 0) + c._count._all);
  }
  const papers = new Map(requests.map((r) => [r.id, storedOpenLinkPaper(r.topic)]));
  const now = Date.now();
  return exams.flatMap((exam) => {
    const paper = papers.get(exam.facultyExamRequestId!);
    if (!paper) return [];
    const ended = exam.status === 'ended' || !exam.openLinkEnabled || exam.endTime.getTime() <= now;
    return [{
      id: exam.id,
      title: exam.title,
      startsAt: exam.startTime.toISOString(),
      endsAt: exam.endTime.toISOString(),
      state: ended ? 'ended' : exam.startTime.getTime() > now ? 'scheduled' : 'live',
      joined: exam._count.openLinkEntries,
      submitted: submitted.get(exam.facultyExamRequestId!) ?? 0,
      mcqCount: paper.mcqs.length,
      programCount: paper.programs.length,
    } satisfies OpenLinkReportExam];
  });
}

type Summary = Pick<
  OpenLinkReportRow,
  'attemptId' | 'status' | 'startedAt' | 'submittedAt' | 'mcqMarks' | 'mcqMax' | 'codingMarks' | 'codingMax' | 'programsAttempted' | 'earnedMarks' | 'totalMarks' | 'percentage' | 'gradingPending' | 'attemptNumber' | 'live'
> & { name: string; roll: string; email: string; branch: string; year: string };

const EMPTY = {
  attemptId: null,
  status: 'not-started' as const,
  startedAt: null,
  submittedAt: null,
  mcqMarks: null,
  mcqMax: null,
  codingMarks: null,
  codingMax: null,
  programsAttempted: null,
  earnedMarks: null,
  totalMarks: null,
  percentage: null,
  gradingPending: false,
  attemptNumber: 1,
};

const closeExpired = () =>
  closeExpiredOpenLinkAttempts().catch((err) =>
    console.warn('[open-link reports] close failed:', err instanceof Error ? err.message : err),
  );

type AttemptRow = {
  id: string;
  userId: string;
  testTitle: string | null;
  startedAt: Date | null;
  createdAt: Date;
  completedAt: Date | null;
  percentageScore: unknown;
  answers: unknown;
};

function summarize(row: AttemptRow): Summary {
  const answers = (row.answers && typeof row.answers === 'object' ? row.answers : {}) as Record<string, unknown>;
  const snap = (answers.__openLinkStudent ?? {}) as Record<string, string | null>;
  const card = row.completedAt ? parseElevateXScorecardFromAnswers(answers) : null;
  if (card?.gradingPending) enqueueOpenLinkGrading(row.id);
  const meta = card?.openLinkMeta;
  const keptTotal = meta?.keptPercentage != null;
  const mcq = card?.sections.find((s) => s.sectionId === 'technical');
  const coding = card?.sections.find((s) => s.sectionId === 'programming');
  const title = row.testTitle ?? '';
  const proctor = (answers.__proctor ?? {}) as { autoSubmitted?: boolean };
  const status: OpenLinkReportStatus = !row.completedAt
    ? 'writing'
    : meta?.closedByServer || !card || answers.__placement
      ? 'closed-by-server'
      : proctor.autoSubmitted || title.endsWith('(auto-submit)')
        ? 'auto-submitted'
        : title.endsWith('(time up)')
          ? 'time-up'
          : 'submitted';
  const progress = (answers.__placement ?? {}) as { earnedMarks?: number; totalMarks?: number; answered?: number; programs?: number };
  return {
    name: card?.candidate.fullName || snap.fullName || '',
    roll: card?.candidate.hallTicket || snap.rollNumber || '',
    email: card?.candidate.email || snap.email || '',
    branch: card?.candidate.branch || snap.branch || '',
    year: card?.candidate.year || snap.year || '',
    attemptId: row.id,
    status,
    startedAt: (row.startedAt ?? row.createdAt).toISOString(),
    submittedAt: row.completedAt ? card?.completedAt || row.completedAt.toISOString() : null,
    mcqMarks: mcq && !keptTotal ? mcq.earned : null,
    mcqMax: mcq?.marks ?? null,
    codingMarks: coding ? coding.earned : null,
    codingMax: coding?.marks ?? null,
    programsAttempted: card ? (card.problemResults ?? []).filter((p) => p.sourceCode?.trim()).length : null,
    earnedMarks: card?.earnedMarks ?? null,
    totalMarks: card?.totalMarks ?? null,
    percentage: card ? card.percentage : row.completedAt && row.percentageScore != null ? Number(row.percentageScore) : null,
    gradingPending: Boolean(card?.gradingPending),
    attemptNumber: retakeOf(answers) ? 2 : 1,
    ...(row.completedAt
      ? {}
      : {
          live: {
            percentage: Number(row.percentageScore ?? 0) || 0,
            earnedMarks: progress.earnedMarks ?? 0,
            totalMarks: progress.totalMarks ?? null,
            answered: progress.answered ?? 0,
            programs: progress.programs ?? 0,
          },
        }),
  };
}

// The live dashboard asks every few seconds, so finished reports are read only when they change.
const finished = new Map<string, { stamp: string; summary: Summary }>();

/** Every student who joined or wrote one open-link exam. Null when the exam is unknown. */
export async function listOpenLinkReportRows(
  examId: string,
  opts: { live?: boolean } = {},
): Promise<OpenLinkReportRow[] | null> {
  if (!UUID.test(examId)) return null;
  const exam = await prisma.exam.findUnique({ where: { id: examId }, select: examSelect });
  if (!exam?.facultyExamRequestId) return null;
  const request = await prisma.facultyExamRequest.findUnique({ where: { id: exam.facultyExamRequestId }, select: { topic: true } });
  if (!storedOpenLinkPaper(request?.topic)) return null;
  await closeExpired();
  const [entries, schedules] = await Promise.all([
    prisma.examOpenLinkEntry.findMany({ where: { examId }, orderBy: { createdAt: 'asc' } }),
    prisma.examSchedule.findMany({ where: { facultyExamRequestId: exam.facultyExamRequestId }, select: { id: true } }),
  ]);
  const heads = schedules.length
    ? await prisma.testAttempt.findMany({
        where: { scheduleId: { in: schedules.map((s) => s.id) } },
        select: { id: true, userId: true, completedAt: true, totalScore: true, percentageScore: true },
      })
    : [];

  const found: Array<{ userId: string; summary: Summary }> = [];
  const stamps = new Map<string, string>();
  const ids: string[] = [];
  for (const head of heads) {
    const stamp = head.completedAt ? `${head.completedAt.getTime()}:${Number(head.totalScore)}:${Number(head.percentageScore)}` : '';
    const hit = opts.live && stamp ? finished.get(head.id) : undefined;
    if (hit && hit.stamp === stamp) {
      found.push({ userId: head.userId, summary: hit.summary });
      continue;
    }
    if (stamp) stamps.set(head.id, stamp);
    ids.push(head.id);
  }
  if (finished.size > 5000) finished.clear();
  // Full reports are large, so read them in batches and keep only the summary.
  for (let i = 0; i < ids.length; i += 100) {
    const rows = await prisma.testAttempt.findMany({
      where: { id: { in: ids.slice(i, i + 100) } },
      select: { id: true, userId: true, testTitle: true, startedAt: true, createdAt: true, completedAt: true, percentageScore: true, answers: true },
    });
    for (const row of rows) {
      const summary = summarize(row);
      const stamp = stamps.get(row.id);
      if (opts.live && stamp && summary.submittedAt && !summary.gradingPending) finished.set(row.id, { stamp, summary });
      found.push({ userId: row.userId, summary });
    }
  }

  const byUser = new Map<string, Summary>();
  for (const { userId, summary } of found) {
    const prev = byUser.get(userId);
    // The live board follows the newest attempt.
    const wins = !prev
      ? true
      : opts.live || Boolean(prev.submittedAt) === Boolean(summary.submittedAt)
        ? (summary.attemptNumber ?? 1) - (prev.attemptNumber ?? 1) > 0 ||
          ((summary.attemptNumber ?? 1) === (prev.attemptNumber ?? 1) && (summary.startedAt ?? '') >= (prev.startedAt ?? ''))
        : Boolean(summary.submittedAt);
    if (wins) byUser.set(userId, summary);
  }

  const strip = ({ name: _n, roll: _r, email: _e, branch: _b, year: _y, live, ...rest }: Summary) => ({
    ...rest,
    ...(opts.live && live ? { live } : {}),
  });
  const seen = new Set<string>();
  const out: OpenLinkReportRow[] = entries.map((e) => {
    const s = e.userId && !seen.has(e.userId) ? byUser.get(e.userId) : undefined;
    if (e.userId) seen.add(e.userId);
    return {
      id: e.id,
      userId: e.userId,
      fullName: e.fullName || s?.name || e.rollNumber,
      rollNumber: e.rollNumber || s?.roll || '',
      email: e.email || s?.email || '',
      branch: e.branch || s?.branch || '',
      year: e.year || s?.year || '',
      cameraRequired: e.cameraRequired,
      ...(s ? strip(s) : EMPTY),
    };
  });
  for (const [userId, s] of byUser) {
    if (seen.has(userId)) continue;
    out.push({ id: s.attemptId!, userId, fullName: s.name || s.roll || 'Student', rollNumber: s.roll, email: s.email, branch: s.branch, year: s.year, cameraRequired: null, ...strip(s) });
  }
  return out.sort((a, b) => (b.percentage ?? -1) - (a.percentage ?? -1) || a.fullName.localeCompare(b.fullName));
}
