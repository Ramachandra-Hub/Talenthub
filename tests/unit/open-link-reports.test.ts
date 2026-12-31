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

import * as reportsRoute from '@/app/api/admin/test-reports/open-link/route';
import { closeExpiredOpenLinkAttempts, ensureOpenLinkReport, recoverOpenLinkExam, recoverProgramsFromRuns } from '@/lib/elevatex/open-link-recovery';
import { finalizeOpenElevateXAttemptsAfterExamPrisma } from '@/lib/elevatex/exam-window';
import { tidyOpenLinkScorecard } from '@/lib/placement/open-link-report';
import { buildOpenLinkReportPdfDoc } from '@/lib/placement/open-link-report-pdf';
import { computeCodingRubric } from '@/lib/exam-v2/coding-rubric';
import { prisma as realPrisma } from '@/lib/prisma';
import * as attemptRoute from '@/app/api/student/elevatex/attempt/route';
import * as statusRoute from '@/app/api/student/elevatex/attempt-status/route';
import { ACADEMIC_YEARS, DEPARTMENTS } from '@/lib/college-brand';
import { isOpenLinkGradingQueued } from '@/lib/elevatex/open-link-grading-queue';
import { joinOpenExam } from '@/lib/exams/open-exam-link';
import { publishBuilderOpenLinkExam } from '@/lib/exams/publish-builder-open-link';
import { sessionFromStatus, type ElevateXAttemptStatus } from '@/lib/placement/elevatex-attempt';
import { parseElevateXExamConfig, serializeElevateXExamConfig } from '@/lib/placement/elevatex-exam-config';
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
const api = (q = '') => reportsRoute.GET(new Request(`http://test/r${q}`));

describe('open-link reports', () => {
  it('gives no parameter points to empty programs, including old reports', async () => {
    await publish();
    const s = await start(reserved.tokens.camera);
    await s.submit({ mcqAnswers: {}, coding: solve(['tb-easy-odd-even']) });
    const card = await settle(s.started.attemptId!);
    const empty = card.problemResults!.filter((p) => !p.sourceCode);
    expect(empty).toHaveLength(7);
    expect(empty.every((p) => p.rubric!.totalEarned === 0 && p.statement)).toBe(true);
    const done = card.problemResults!.find((p) => p.sourceCode)!;
    expect(done.rubric!.parameters.filter((p) => p.earned > 0).length).toBeGreaterThan(6);
    expect(card.codingAnalysis!.aggregate.totalEarned).toBe(done.rubric!.totalEarned);

    const old = computeCodingRubric({ passed: 0, total: 4, compileOk: false, sourceCode: '', hadCompileError: false, hadRuntimeError: false });
    const tidy = tidyOpenLinkScorecard({ ...card, problemResults: empty.map((p) => ({ ...p, rubric: old })) });
    expect(tidy.codingAnalysis).toBeNull();
    expect(tidy.problemResults!.every((p) => p.rubric!.totalEarned === 0)).toBe(true);
  });

  it('autosaves answers and builds a full report when the browser never submits', async () => {
    await publish();
    const s = await start(reserved.tokens.noCamera);
    const id = s.started.attemptId!;
    const openLink = { mcqAnswers: { [s.mcqs[0]!.id]: pick(s.mcqs[0]!), bogus: 'A' }, coding: solve(['tb-easy-odd-even']) };
    const progress = (extra = {}) => post({ action: 'progress', scheduleId: s.scheduleId, attemptId: id, scorePercent: 0, ...extra });
    expect((await progress({ openLink })).saved).toBe(true);
    await progress();
    expect(Object.keys(row(id).answers.__openLinkDraft.mcqAnswers)).toEqual([s.mcqs[0]!.id]);

    const resumed = sessionFromStatus(await status(s.scheduleId))!;
    const tech = resumed.sectionStates.technical!;
    const code = resumed.sectionStates.programming!;
    expect(tech.kind === 'technical' && tech.mcq!.answers[s.mcqs[0]!.id]).toBe(pick(s.mcqs[0]!));
    expect(code.kind === 'coding' && Object.keys(code.submissions)).toEqual(['tb-easy-odd-even']);

    expect(await ensureOpenLinkReport(id)).toEqual({ open: true });
    expect(await closeExpiredOpenLinkAttempts()).toBe(0);
    age(id);
    expect(await closeExpiredOpenLinkAttempts()).toBe(1);
    const card = await settle(id);
    expect(card.mcqReviews!.map((r) => r.question)).toEqual(s.mcqs.map((q) => q.question_text));
    expect(card.mcqReviews![0]!.earned).toBe(2);
    expect(card.problemResults).toHaveLength(8);
    expect(card.problemResults!.find((p) => p.sourceCode)!.passedTests).toBe(4);
    expect(card.openLinkMeta).toEqual({ closedByServer: true });
    expect(card.candidate.fullName).toBe(`Student ${n}`);
    expect(row(id).totalScore).toBe(card.earnedMarks);
  });

  it('lets a late submission replace a force-closed report', async () => {
    await publish();
    const s = await start(reserved.tokens.camera);
    const id = s.started.attemptId!;
    expect(await finalizeOpenElevateXAttemptsAfterExamPrisma({ force: true })).toBe(1);
    expect(row(id).answers.scorecard.mcqReviews).toHaveLength(25);
    expect((await s.submit({ mcqAnswers: { [s.mcqs[1]!.id]: pick(s.mcqs[1]!) } })).alreadyCompleted).toBe(false);
    expect(row(id).answers.scorecard.earnedMarks).toBe(2);
  });

  it('keeps full reports for timeout and proctor auto-submit', async () => {
    await publish();
    for (const [reason, auto] of [['timeout', false], ['timeout', true]] as const) {
      const s = await start(reserved.tokens.camera);
      await post({ action: 'submit', scheduleId: s.scheduleId, attemptId: s.started.attemptId, reason, answers: { __proctor: { autoSubmitted: auto }, __openLink: { mcqAnswers: { [s.mcqs[0]!.id]: pick(s.mcqs[0]!) }, coding: solve(['tb-easy-fibonacci']) } } });
      const card = await settle(s.started.attemptId!);
      expect(card.mcqReviews).toHaveLength(25);
      expect(card.problemResults!.filter((p) => p.sourceCode)).toHaveLength(1);
    }
    h.user = ADMIN;
    const { rows } = await (await api(`?examId=${reserved.examId}`)).json();
    expect(rows.map((r: { status: string }) => r.status).sort()).toEqual(['auto-submitted', 'time-up']);
  });

  it('recovers programs from the run history and keeps the original', async () => {
    await publish();
    const request = db.$rows('facultyExamRequest')[0];
    const config = parseElevateXExamConfig(request.topic)!;
    request.topic = serializeElevateXExamConfig({ ...config, jumblePerStudent: undefined });
    const s = await start(reserved.tokens.camera);
    const id = s.started.attemptId!;
    await s.submit({ mcqAnswers: { [s.mcqs[0]!.id]: pick(s.mcqs[0]!) } });
    const p = s.programs.find((x) => x.id === 'tb-easy-odd-even')!;
    const at = (ms: number) => new Date(row(id).startedAt.getTime() + ms);
    const run = (over: object) => db.codingSubmission.create({ data: { userId: row(id).userId, language: 'python', stdin: p.sampleInput, status: 'accepted', stdout: '', createdAt: at(0), ...over } });
    await run({ sourceCode: OPEN_LINK_SOLUTIONS[p.id], stdout: p.sampleOutput });
    await run({ sourceCode: 'oops(', status: 'error', createdAt: at(1) });
    await run({ sourceCode: 'print(0)', stdin: 'unrelated' });
    await run({ sourceCode: 'print(9)', stdout: p.sampleOutput, createdAt: at(-60_000) });

    const other = await start(reserved.tokens.camera);
    const oid = other.started.attemptId!;
    Object.assign(row(oid), { status: 'completed', completedAt: new Date(), percentageScore: 20, score: 20, answers: { __placement: {} } });

    expect(await recoverOpenLinkExam(reserved.examId, { dryRun: true })).toMatchObject({ rebuilt: 2, withCode: 1 });
    expect(row(oid).answers.scorecard).toBeUndefined();
    expect(await recoverOpenLinkExam(reserved.examId)).toMatchObject({ rebuilt: 2, withCode: 1, programs: 1, mcqKept: 1, mcqMissing: 1 });
    const card = await settle(id);
    expect(card.sections[0]!.earned).toBe(2);
    expect(card.earnedMarks).toBeGreaterThan(2);
    expect(card.problemResults!.find((x) => x.sourceCode)).toMatchObject({ recovered: true, passedTests: 4 });
    expect(row(id).answers.__openLinkOriginal.totalScore).toBe(2);
    expect(row(oid).answers.scorecard).toMatchObject({ percentage: 20, earnedMarks: 30 });
    expect(row(oid).answers.scorecard.mcqReviews).toHaveLength(25);
    expect(buildOpenLinkReportPdfDoc(card).getNumberOfPages()).toBeGreaterThan(1);
    expect(await recoverOpenLinkExam(reserved.examId)).toMatchObject({ rebuilt: 0, skipped: 2 });
    expect(recoverProgramsFromRuns([p, { ...p, id: 'twin' }], db.$rows('codingSubmission'))).toEqual({});
  });

  it('uses the stored questions of an older paper', async () => {
    await publish();
    const s = await start(reserved.tokens.camera);
    const id = s.started.attemptId!;
    const request = db.$rows('facultyExamRequest')[0];
    const config = parseElevateXExamConfig(request.topic)!;
    request.topic = serializeElevateXExamConfig({ ...config, jumblePerStudent: undefined, mcqQuestions: technicalBitsMcqBank().slice(0, 30), programmingProblems: config.programmingProblems.slice(0, 6) });
    Object.assign(row(id), { status: 'completed', completedAt: new Date(), percentageScore: 10, answers: { __placement: {} } });
    const out = await ensureOpenLinkReport(id);
    expect(out && 'card' in out && [out.card.mcqReviews!.length, out.card.problemResults!.length]).toEqual([30, 6]);
  });

  it('lists exams and every student for admins only', async () => {
    await publish();
    const s = await start(reserved.tokens.camera);
    await s.submit({ mcqAnswers: { [s.mcqs[0]!.id]: pick(s.mcqs[0]!) } });
    await start(reserved.tokens.noCamera);
    await join(reserved.tokens.camera);
    expect((await api()).status).toBe(403);
    h.user = ADMIN;
    const { exams } = await (await api()).json();
    expect(exams).toMatchObject([{ id: reserved.examId, state: 'live', joined: 3, submitted: 1, mcqCount: 25, programCount: 8 }]);
    const { rows } = await (await api(`?examId=${reserved.examId}`)).json();
    expect(rows.map((r: { status: string }) => r.status)).toEqual(['submitted', 'writing', 'not-started']);
    expect(rows[0]).toMatchObject({ mcqMarks: 2, earnedMarks: 2, totalMarks: 150 });
    expect((await api(`?examId=${randomUUID()}`)).status).toBe(404);
  });
});
