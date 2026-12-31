import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as XLSX from 'xlsx';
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

import { prisma as realPrisma } from '@/lib/prisma';
import * as attemptRoute from '@/app/api/student/elevatex/attempt/route';
import * as statusRoute from '@/app/api/student/elevatex/attempt-status/route';
import * as exportRoute from '@/app/api/exams/[id]/open-link/export/route';
import { endOpenLinkExamByOverviewId } from '@/lib/admin/end-open-link-exam';
import { ACADEMIC_YEARS, DEPARTMENTS } from '@/lib/college-brand';
import { isOpenLinkGradingQueued, resumePendingOpenLinkGrading } from '@/lib/elevatex/open-link-grading-queue';
import { getOpenExamByToken, joinOpenExam } from '@/lib/exams/open-exam-link';
import { publishBuilderOpenLinkExam } from '@/lib/exams/publish-builder-open-link';
import { sessionFromStatus, type ElevateXAttemptStatus } from '@/lib/placement/elevatex-attempt';
import { parseElevateXExamConfig, serializeElevateXExamConfig } from '@/lib/placement/elevatex-exam-config';
import { buildOpenLinkMcqs, openLinkCodingProblems, openLinkPaperForAttempt } from '@/lib/placement/open-link-paper';
import { technicalBitsMcqBank } from '@/lib/placement/technical-bits-mcq-bank';
import { computePlacementScorecard } from '@/lib/placement/scoring';
import { encodeElevateXScorecardAnswers } from '@/lib/placement/scorecard-payload';
import { saveAttemptDraft } from '@/lib/placement/session';
import type { PlacementScorecard } from '@/lib/placement/types';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = realPrisma as any;
const ADMIN = { id: '11111111-1111-4111-8111-111111111111', role: 'admin' };
const text = (q: Question) => String(q.options!['ABCD'.indexOf(q.correct_answer)]);
// The answer key comes from the original bank, independent of any shuffling.
const KEY = new Map(technicalBitsMcqBank().map((q) => [q.question_text, text(q)]));
const pick = (q: Question, right = true) => 'ABCD'[q.options!.findIndex((o) => (String(o) === KEY.get(q.question_text)) === right)]!;
const ids = (rows: { id: string }[]) => rows.map((r) => r.id);
const sorted = (rows: { id: string }[]) => ids(rows).sort();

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

describe('jumbled open-link paper', () => {
  it('gives 300 students the same questions in their own order', () => {
    const mcqs = buildOpenLinkMcqs('exam');
    const programs = openLinkCodingProblems('exam');
    const before = JSON.stringify([mcqs, programs]);
    const mcqOrders = new Set<string>();
    const programOrders = new Set<string>();
    const letters: Record<string, number> = { A: 0, B: 0, C: 0, D: 0 };
    for (let i = 0; i < 300; i += 1) {
      const paper = openLinkPaperForAttempt(mcqs, programs, randomUUID());
      expect(sorted(paper.mcqs)).toEqual(sorted(mcqs));
      expect(sorted(paper.programs)).toEqual(sorted(programs));
      for (const q of paper.mcqs) {
        expect(text(q)).toBe(KEY.get(q.question_text));
        expect([q.option_a, q.option_b, q.option_c, q.option_d]).toEqual(q.options);
        letters[q.correct_answer]! += 1;
      }
      mcqOrders.add(ids(paper.mcqs).join());
      programOrders.add(ids(paper.programs).join());
    }
    expect(JSON.stringify([mcqs, programs])).toBe(before);
    expect(mcqOrders.size).toBe(300);
    expect(programOrders.size).toBeGreaterThan(280);
    for (const count of Object.values(letters)) expect(count).toBeGreaterThan(1500);
    expect(openLinkPaperForAttempt(mcqs, programs, 'x')).toEqual(openLinkPaperForAttempt(mcqs, programs, 'x'));
  });

  it('keeps the answer of every question in the bank', () => {
    for (const q of openLinkPaperForAttempt(technicalBitsMcqBank(), [], 'any').mcqs) {
      expect(new Set(q.options).size, q.question_text).toBe(4);
      expect(text(q)).toBe(KEY.get(q.question_text));
    }
  });

  it('publishes both reserved links once and refuses reused tokens', async () => {
    const exam = await publish();
    expect(exam).toMatchObject({ examId: reserved.examId, openLinkPath: `/join/${reserved.tokens.camera}`, openLinkNoCameraPath: `/join/${reserved.tokens.noCamera}` });
    expect(parseElevateXExamConfig(db.$rows('facultyExamRequest')[0].topic)?.jumblePerStudent).toBe(true);
    expect((await getOpenExamByToken(reserved.tokens.camera))?.cameraRequired).toBe(true);
    expect((await getOpenExamByToken(reserved.tokens.noCamera))?.cameraRequired).toBe(false);
    await expect(publish({ reserved: { ...reserved, examId: randomUUID() } })).rejects.toThrow(/already in use/);
    const other = await publish({ reserved: undefined });
    expect(other.openLinkPath).toMatch(/^\/join\/[0-9a-f]{32}$/);
    expect(other.openLinkPath).not.toBe(other.openLinkNoCameraPath);
  });

  it('serves one paper through both links and grades real Python', async () => {
    h.real = true;
    await publish();
    const cam = await start(reserved.tokens.camera);
    expect(cam.started).toMatchObject({ cameraRequired: true, examTotalMarks: 150, examDurationSec: 5400 });
    expect(JSON.stringify(cam.mcqs)).not.toMatch(/Correct answer/);
    expect(cam.mcqs.every((q) => q.correct_answer === '')).toBe(true);

    // The browser shows exactly what the server sent, also after a refresh.
    const session = sessionFromStatus(cam.started)!;
    const tech = session.sectionStates.technical!;
    const code = session.sectionStates.programming!;
    if (tech.kind !== 'technical' || code.kind !== 'coding') throw new Error('missing section');
    expect(ids(tech.mcq!.questions)).toEqual(ids(cam.mcqs));
    expect(ids(code.problems)).toEqual(ids(cam.programs));
    tech.mcq!.answers = Object.fromEntries(cam.mcqs.map((q) => [q.id, pick(q)]));
    saveAttemptDraft(session);
    const again = await status(cam.scheduleId);
    expect(again.mcqQuestions).toEqual(cam.mcqs);
    expect(again.programmingProblems).toEqual(cam.programs);
    const resumed = sessionFromStatus(again)!.sectionStates.technical!;
    expect(resumed.kind === 'technical' && resumed.mcq).toEqual(tech.mcq);

    expect((await cam.submit({ mcqAnswers: tech.mcq!.answers, coding: solve() }, encodeElevateXScorecardAnswers(computePlacementScorecard(session)))).ok).toBe(true);
    const card = await settle(cam.started.attemptId!);
    expect(card.gradingPending).toBeUndefined();
    expect(card.totalMarks).toBe(150);
    expect(card.sections[0]!.earned).toBe(50);
    expect(card.problemResults!.map((r) => [r.title, r.passedTests])).toEqual(cam.programs.map((p) => [p.title, 4]));
    expect(card.sections[1]!.earned).toBeGreaterThan(70);
    expect(card.mcqReviews!.map((r) => r.question)).toEqual(cam.mcqs.map((q) => q.question_text));
    expect(card.mcqReviews!.every((r) => r.correctAnswerText === KEY.get(r.question))).toBe(true);

    h.real = false;
    const noCam = await start(reserved.tokens.noCamera);
    expect(noCam.scheduleId).toBe(cam.scheduleId);
    expect(noCam.started.cameraRequired).toBe(false);
    expect(sorted(noCam.mcqs)).toEqual(sorted(cam.mcqs));
    expect(sorted(noCam.programs)).toEqual(sorted(cam.programs));
    expect(ids(noCam.mcqs)).not.toEqual(ids(cam.mcqs));
    const mcqAnswers = Object.fromEntries(noCam.mcqs.slice(0, 20).map((q, i) => [q.id, pick(q, i < 15)]));
    await noCam.submit({ mcqAnswers, coding: { ...solve(['tb-hard-edit-distance']), 'tb-easy-fibonacci': { language: 'python', sourceCode: 'print(1)', passedCases: 4 } } });
    const second = await settle(noCam.started.attemptId!);
    expect(second.sections[0]).toMatchObject({ earned: 30, correct: 15, wrong: 5, skipped: 5 });
    const byTitle = (t: string) => second.problemResults!.find((r) => r.title.includes(t))!;
    expect(byTitle('Edit Distance')).toMatchObject({ passedTests: 4, marks: 20, status: 'passed' });
    expect(byTitle('Fibonacci')).toMatchObject({ passedTests: 0, marks: 5 });
  }, 120_000);

  it('keeps one attempt and one order when a student switches links', async () => {
    await publish();
    const first = await start(reserved.tokens.camera);
    const scheduleId = await join(reserved.tokens.noCamera, n);
    const again = await status(scheduleId);
    expect(again).toMatchObject({ attemptId: first.started.attemptId, cameraRequired: false });
    expect(again.mcqQuestions).toEqual(first.mcqs);
    expect(db.$rows('testAttempt')).toHaveLength(1);
  });

  it('finishes grading later and still accepts answers after the exam is ended', async () => {
    const exam = await publish();
    const s = await start(reserved.tokens.noCamera);
    expect(await endOpenLinkExamByOverviewId(`exam:${exam.examId}`)).toMatchObject({ ok: true });
    expect(await getOpenExamByToken(reserved.tokens.noCamera)).toBeNull();
    h.down = true;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect((await s.submit({ mcqAnswers: { [s.mcqs[0]!.id]: pick(s.mcqs[0]!) }, coding: solve(['tb-easy-odd-even']) })).ok).toBe(true);
    expect(await settle(s.started.attemptId!)).toMatchObject({ gradingPending: true, earnedMarks: 2 });

    h.user = ADMIN;
    const sheet = async () => {
      const res = await exportRoute.GET(new Request('http://test/e') as never, { params: Promise.resolve({ id: exam.examId }) });
      const wb = XLSX.read(Buffer.from(await res.arrayBuffer()));
      return XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[wb.SheetNames[0]!]!)[0]!;
    };
    expect((await sheet()).Status).toBe('Programs still being graded');
    await settle(s.started.attemptId!);
    warn.mockRestore();
    h.down = false;
    expect(await resumePendingOpenLinkGrading()).toBe(1);
    const card = await settle(s.started.attemptId!);
    expect(card.sections[0]!.earned).toBe(2);
    expect(card.earnedMarks).toBeGreaterThan(2);
    expect(await sheet()).toMatchObject({ Status: 'Final', 'Marks earned': card.earnedMarks });
  });

  it('leaves exams published before jumbling in their original order', async () => {
    await publish();
    const request = db.$rows('facultyExamRequest')[0];
    const config = parseElevateXExamConfig(request.topic)!;
    request.topic = serializeElevateXExamConfig({ ...config, jumblePerStudent: undefined });
    const s = await start(reserved.tokens.camera);
    expect(ids(s.mcqs)).toEqual(ids(config.mcqQuestions!));
    await s.submit({ mcqAnswers: { [s.mcqs[0]!.id]: pick(s.mcqs[0]!) }, coding: solve(['tb-easy-odd-even']) });
    expect((await settle(s.started.attemptId!)).sections[0]!.earned).toBe(2);
  });
});
