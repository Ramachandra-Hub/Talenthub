import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Question } from '@/lib/types';
import { OPEN_LINK_SOLUTIONS } from '../helpers/open-link-solutions';

const h = vi.hoisted(() => ({ user: null as null | { id: string; role: string }, real: false, down: false }));

vi.mock('@/lib/prisma', async () => ({ prisma: (await import('../helpers/fake-prisma')).createFakePrisma() }));
vi.mock('@/lib/server-auth', () => ({
  requireAuth: async (roles: string[]) =>
    h.user && roles.includes(h.user.role)
      ? { ctx: { user: h.user } }
      : { response: Response.json({ error: 'Forbidden' }, { status: h.user ? 403 : 401 }) },
}));
vi.mock('@/lib/student-session-lock-prisma', () => ({ releaseStudentSessionPrisma: async () => undefined }));
vi.mock('@/lib/password', () => ({ hashPassword: async () => 'hash' }));
vi.mock('@/lib/exam-builder/create-exam-request', async () => {
  const { fakeCreateExamRequest } = await import('../helpers/fake-publish');
  return { createFacultyExamRequestRecord: (_: unknown, input: unknown) => fakeCreateExamRequest(input) };
});
vi.mock('@/lib/coding/execute', async (original) => {
  const actual = await original<typeof import('@/lib/coding/execute')>();
  const { OPEN_LINK_CODING_PROBLEMS } = await import('@/lib/placement/open-link-coding');
  const { OPEN_LINK_SOLUTIONS: solutions } = await import('../helpers/open-link-solutions');
  return {
    executeCode: async (...args: Parameters<typeof actual.executeCode>) => {
      if (h.down) return { stdout: '', stderr: 'busy', exitCode: 1, runtimeMs: 0, engine: 'fallback' };
      if (h.real) return actual.executeCode(...args);
      const [, code, stdin] = args;
      const problem = OPEN_LINK_CODING_PROBLEMS.find((p) => solutions[p.id] === code);
      const hit = problem?.testCases.find((t) => t.input === stdin);
      return { stdout: hit?.expectedOutput ?? 'wrong', stderr: '', exitCode: 0, runtimeMs: 5, engine: 'piston' };
    },
  };
});

import { listOpenLinkReportRows } from '@/lib/admin/open-link-reports';
import { openLinkLiveBoard } from '@/lib/admin/open-link-live-board';
import { findResumableElevateX } from '@/lib/elevatex/assigned-window';
import { closeExpiredOpenLinkAttempts, } from '@/lib/elevatex/open-link-recovery';
import { finalizeOpenElevateXAttemptsAfterExamPrisma } from '@/lib/elevatex/exam-window';
import { prisma as realPrisma } from '@/lib/prisma';
import * as attemptRoute from '@/app/api/student/elevatex/attempt/route';
import * as statusRoute from '@/app/api/student/elevatex/attempt-status/route';
import { ACADEMIC_YEARS, DEPARTMENTS } from '@/lib/college-brand';
import { isOpenLinkGradingQueued } from '@/lib/elevatex/open-link-grading-queue';
import { joinOpenExam } from '@/lib/exams/open-exam-link';
import { publishBuilderOpenLinkExam } from '@/lib/exams/publish-builder-open-link';
import { type ElevateXAttemptStatus } from '@/lib/placement/elevatex-attempt';
import { technicalBitsMcqBank } from '@/lib/placement/technical-bits-mcq-bank';
import type { PlacementScorecard } from '@/lib/placement/types';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = realPrisma as any;
const ADMIN = { id: '11111111-1111-4111-8111-111111111111', role: 'admin' };
const text = (q: Question) => String(q.options!['ABCD'.indexOf(q.correct_answer)]);
// The answer key comes from the original bank, independent of any shuffling.
const KEY = new Map(technicalBitsMcqBank().map((q) => [q.question_text, text(q)]));
const pick = (q: Question, right = true) => 'ABCD'[q.options!.findIndex((o) => (String(o) === KEY.get(q.question_text)) === right)]!;

const reserved = { examId: randomUUID(), tokens: { camera: 'a'.repeat(32), noCamera: 'b'.repeat(32) } };
const publish = (over = {}) =>
  publishBuilderOpenLinkExam({} as never, {
    creatorUserId: ADMIN.id,
    title: 'Open link examination',
    startsAt: new Date(Date.now() - 60_000),
    endsAt: new Date(Date.now() + 4 * 3_600_000),
    reserved,
    ...over,
  });

let n = 0;
const join = async (token: string, who = ++n) => {
  const joined = await joinOpenExam({
    token,
    fullName: `Student ${who}`,
    rollNumber: `21CS${100 + who}`,
    email: `s${who}@example.com`,
    branch: DEPARTMENTS[0],
    year: ACADEMIC_YEARS[0],
  });
  h.user = { id: joined.userId, role: 'student' };
  return new URL(joined.takeUrl, 'http://test').searchParams.get('scheduleId')!;
};
const post = async (data: unknown) =>
  (await attemptRoute.POST(new Request('http://test/a', { method: 'POST', body: JSON.stringify(data) }))).json();
const status = async (scheduleId: string) =>
  (await (await statusRoute.GET(new Request(`http://test/s?scheduleId=${scheduleId}`))).json()) as ElevateXAttemptStatus;
const settle = async (id: string): Promise<PlacementScorecard> => {
  while (isOpenLinkGradingQueued(id)) await new Promise((r) => setTimeout(r, 10));
  return db.$rows('testAttempt').find((r: { id: string }) => r.id === id).answers.scorecard;
};
const solve = (only = Object.keys(OPEN_LINK_SOLUTIONS)) =>
  Object.fromEntries(only.map((id) => [id, { problemId: id, language: 'python', sourceCode: OPEN_LINK_SOLUTIONS[id] }]));
const start = async (token: string) => {
  const scheduleId = await join(token);
  const started = (await post({ action: 'start', scheduleId })) as ElevateXAttemptStatus;
  const submit = (open: unknown, extra = {}) =>
    post({ action: 'submit', scheduleId, attemptId: started.attemptId, answers: { ...extra, __openLink: open } });
  return { scheduleId, started, submit, mcqs: started.mcqQuestions!, programs: started.programmingProblems! };
};

beforeEach(() => {
  process.env.CODING_DISABLE_WANDBOX = '1';
  db.$reset();
  Object.assign(h, { user: null, real: false, down: false });
  const store = new Map<string, string>();
  const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) };
  vi.stubGlobal('window', { location: { search: '?scheduleId=x' }, localStorage: storage, sessionStorage: storage });
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const row = (id: string): any => db.$rows('testAttempt').find((r: { id: string }) => r.id === id);
const age = (id: string) => {
  row(id).startedAt = new Date(Date.now() - 3 * 3_600_000);
};

const CSE = 'Computer Science Engineering';
const CYBER = 'Computer Science Engineering (Cyber Security)';
const today = { examId: 'bf695947-eb7e-4294-9be1-780c86639a60', tokens: { camera: 'c'.repeat(32), noCamera: 'd'.repeat(32) } };

const joinAs = async (branch: string, who = ++n, token = today.tokens.camera) => {
  const joined = await joinOpenExam({ token, fullName: `Student ${who}`, rollNumber: `24B91A05${10 + who}`, email: `s${who}@example.com`, branch, year: ACADEMIC_YEARS[2] });
  h.user = { id: joined.userId, role: 'student' };
  return new URL(joined.takeUrl, 'http://test').searchParams.get('scheduleId')!;
};
const answersFor = (s: ElevateXAttemptStatus, right: number) =>
  Object.fromEntries(s.mcqQuestions!.slice(0, right).map((q) => [q.id, pick(q)]));
const submit = (scheduleId: string, s: ElevateXAttemptStatus, right: number, coding = {}) =>
  post({ action: 'submit', scheduleId, attemptId: s.attemptId, answers: { __openLink: { mcqAnswers: answersFor(s, right), coding } } });
const begin = async (scheduleId: string, retake = false) => (await post({ action: 'start', scheduleId, retake })) as ElevateXAttemptStatus;
const write = async (branch: string, right = 10, token?: string) => {
  const scheduleId = await joinAs(branch, ++n, token);
  const first = await begin(scheduleId);
  await submit(scheduleId, first, right);
  return { scheduleId, first, who: n };
};
const rows = () => db.$rows('testAttempt');
const liveBoard = async (scheduleId: string) => {
  const s = db.$rows('examSchedule').find((r: { id: string }) => r.id === scheduleId);
  return (await openLinkLiveBoard({ id: s.id, title: s.title, test_id: s.testId, faculty_exam_request_id: s.facultyExamRequestId } as never))!;
};

describe('second attempt', () => {
  beforeEach(() => publish({ reserved: today }));

  it('replaces the first report with the second, even when lower, and allows no third', async () => {
    const { scheduleId, first } = await write(CSE, 10);
    expect(await status(scheduleId)).toMatchObject({ completed: true, retake: 'available', cameraRequired: true });
    // A plain start, such as a retry, never opens the second attempt.
    expect((await begin(scheduleId)).completed).toBe(true);
    expect(rows()).toHaveLength(1);

    const second = await begin(scheduleId, true);
    expect(second).toMatchObject({ inProgress: true, retake: 'used' });
    expect(second.attemptId).not.toBe(first.attemptId);
    expect((await begin(scheduleId, true)).attemptId).toBe(second.attemptId);
    expect((await status(scheduleId)).attemptId).toBe(second.attemptId);
    expect((await findResumableElevateX(h.user!.id))?.exam.attemptId).toBe(second.attemptId);

    // A late retry of the first submission changes nothing.
    expect(await submit(scheduleId, first, 20)).toMatchObject({ ok: true, alreadyCompleted: true });
    await post({ action: 'progress', scheduleId, attemptId: second.attemptId, openLink: { mcqAnswers: answersFor(second, 3), coding: {} } });
    expect(rows()).toHaveLength(1);
    expect((await listOpenLinkReportRows(today.examId))![0]).toMatchObject({ attemptId: second.attemptId, status: 'writing', attemptNumber: 2 });
    expect((await liveBoard(scheduleId)).entries).toMatchObject([{ attempt_id: second.attemptId, earned_marks: 6, answered: 3, attempt_number: 2, submitted_at: null }]);

    await submit(scheduleId, second, 4, solve(['tb-easy-odd-even']));
    const card = await settle(second.attemptId!);
    expect(card.mcqReviews!.map((r) => r.question)).toEqual(second.mcqQuestions!.map((q) => q.question_text));
    expect(card.sections[0]!.earned).toBe(8);
    expect(rows()).toHaveLength(1);
    expect(row(second.attemptId!).answers.__openLinkReplaced.answers.scorecard.earnedMarks).toBe(20);
    expect((await listOpenLinkReportRows(today.examId))![0]).toMatchObject({ attemptId: second.attemptId, attemptNumber: 2 });
    expect(await begin(scheduleId, true)).toMatchObject({ completed: true, retake: 'used', attemptId: second.attemptId });
  });

  it('includes Cyber Security and refuses every other branch', async () => {
    const cyber = await write(CYBER);
    expect((await status(cyber.scheduleId)).retake).toBe('available');
    for (const branch of DEPARTMENTS.filter((d) => d !== CSE && d !== CYBER)) {
      const { scheduleId, first, who } = await write(branch, 1);
      // Rejoining under another branch does not help.
      await joinAs(CSE, who);
      expect(await begin(scheduleId, true)).toMatchObject({ completed: true, retake: 'none', attemptId: first.attemptId, candidate: { branch } });
    }
    expect(rows().every((r: { answers: Record<string, unknown> }) => !r.answers.__openLinkRetake)).toBe(true);
  });

  it('uses the saved answers of an abandoned second attempt', async () => {
    const { scheduleId } = await write(CSE, 10, today.tokens.noCamera);
    expect((await status(scheduleId)).cameraRequired).toBe(false);
    const second = await begin(scheduleId, true);
    await post({ action: 'progress', scheduleId, attemptId: second.attemptId, openLink: { mcqAnswers: answersFor(second, 2), coding: {} } });
    age(second.attemptId!);
    expect(await closeExpiredOpenLinkAttempts()).toBe(1);
    expect(rows()).toHaveLength(1);
    expect(rows()[0].totalScore).toBe(4);
    expect(rows()[0].answers.__openLinkReplaced.totalScore).toBe(20);
  });

  it('keeps the backup when a late submission follows a forced close', async () => {
    const { scheduleId } = await write(CSE, 10);
    const second = await begin(scheduleId, true);
    await finalizeOpenElevateXAttemptsAfterExamPrisma({ force: true });
    await submit(scheduleId, second, 5);
    expect(rows()).toHaveLength(1);
    expect(rows()[0].totalScore).toBe(10);
    expect(rows()[0].answers.__openLinkReplaced.totalScore).toBe(20);
  });

  it('is closed once the window ends and is absent on other exams', async () => {
    const { scheduleId } = await write(CSE);
    db.$rows('examSchedule')[0].endsAt = new Date(Date.now() - 1000);
    expect(await begin(scheduleId, true)).toMatchObject({ completed: true, retake: 'none' });
    await publish();
    const s = await start(reserved.tokens.camera);
    await s.submit({ mcqAnswers: {} });
    const again = await begin(s.scheduleId, true);
    expect(again.completed).toBe(true);
    expect(again.retake).toBeUndefined();
  });
});

describe('open-link live board', () => {
  it('combines both links with real roll numbers and server-scored progress', async () => {
    await publish({ reserved: today });
    const { scheduleId } = await write(CSE, 5);
    await joinAs(CYBER, ++n, today.tokens.noCamera);
    const s = await begin(scheduleId);
    await post({ action: 'progress', scheduleId, attemptId: s.attemptId, scorePercent: 99, openLink: { mcqAnswers: answersFor(s, 15), coding: solve(['tb-easy-odd-even']) } });
    await joinAs(CSE);
    const board = await liveBoard(scheduleId);
    expect(board).toMatchObject({ submitted_count: 1, in_progress_count: 1, open_link: { joined: 3, has_no_camera_link: true } });
    expect(board.entries).toMatchObject([
      { rank: 1, camera_required: true, earned_marks: 10, branch: CSE },
      { rank: 2, camera_required: false, earned_marks: 30, total_marks: 150, score: 20, answered: 15, programs: 1, roll_number: `24B91A05${10 + n - 1}` },
    ]);
  });
});
