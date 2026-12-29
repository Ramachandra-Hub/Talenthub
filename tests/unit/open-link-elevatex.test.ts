import { describe, expect, it } from 'vitest';
import {
  buildOpenLinkMcqs,
  OPEN_LINK_CODING_COUNT,
  OPEN_LINK_MCQ_COUNT,
  OPEN_LINK_TOTAL_MARKS,
  openLinkCodingProblems,
} from '@/lib/placement/open-link-paper';
import { buildOpenLinkScorecard, scoreOpenLinkCoding, scoreOpenLinkMcqs } from '@/lib/placement/open-link-scoring';
import { normalizePlacementScorecard } from '@/lib/placement/scorecard-payload';
import { guestRollForEmail, validateOpenLinkGuest } from '@/lib/exams/open-link-guest';
import { elevateXRequiresStudentRoster } from '@/lib/exam-builder/create-exam-request';
import { localDateTimeValue } from '@/lib/datetime-local';
import { normalizeOpenLinkWindow } from '@/lib/exams/open-link-window';
import { withGeneratedInsertId } from '@/lib/db/insert-id';
import type { PlacementCandidate } from '@/lib/placement/types';

const candidate: PlacementCandidate = {
  fullName: 'Ada Student',
  hallTicket: 'OLTEST',
  departmentId: 'cse',
  startedAt: '2026-12-29T08:00:00.000Z',
  seed: 'seed',
  technicalFormat: 'mcq',
  openLinkPaper: true,
};

describe('open-link ElevateX paper', () => {
  it('builds the technical-assessment pattern: 30 MCQs and 6 programs', () => {
    const questions = buildOpenLinkMcqs('exam-seed');
    expect(questions).toHaveLength(OPEN_LINK_MCQ_COUNT);
    expect(questions.every((q) => q.options?.length === 4)).toBe(true);
    expect(new Set(questions.map((q) => q.question_text)).size).toBe(OPEN_LINK_MCQ_COUNT);
    expect(buildOpenLinkMcqs('exam-seed').map((q) => q.question_text)).toEqual(questions.map((q) => q.question_text));

    const problems = openLinkCodingProblems();
    expect(problems).toHaveLength(OPEN_LINK_CODING_COUNT);
    expect(problems.map((p) => p.marks)).toEqual([10, 10, 15, 15, 20, 20]);
    expect(problems.reduce((sum, p) => sum + (p.marks ?? 0), 0)).toBe(90);
    expect(OPEN_LINK_TOTAL_MARKS).toBe(150);
    expect(problems.every((p) => p.testCases.length >= 3)).toBe(true);
  });

  it('scores answers with 2 marks per correct MCQ and full program marks only when every test passes', () => {
    const questions = buildOpenLinkMcqs('exam-seed');
    const answers = Object.fromEntries(questions.map((q, i) => [q.id, i < 15 ? q.correct_answer : '']));
    const mcq = scoreOpenLinkMcqs(questions, answers);
    expect(mcq.earned).toBe(30);
    expect(mcq.marks).toBe(60);

    const problems = openLinkCodingProblems();
    const coding = scoreOpenLinkCoding(problems, {
      [problems[0]!.id]: {
        problemId: problems[0]!.id,
        language: 'c',
        sourceCode: 'int main(){return 0;}',
        passedCases: 1,
        totalCases: problems[0]!.testCases.length,
        lastRunAt: '2026-12-29T08:10:00.000Z',
      },
      [problems[1]!.id]: {
        problemId: problems[1]!.id,
        language: 'python',
        sourceCode: 'print(1)',
        passedCases: problems[1]!.testCases.length,
        totalCases: problems[1]!.testCases.length,
        lastRunAt: '2026-12-29T08:10:00.000Z',
      },
    });
    expect(coding.earned).toBe(10);
    expect(coding.problemResults[0]?.earned).toBe(0);

    const card = buildOpenLinkScorecard({
      candidate,
      questions,
      answers,
      problems,
      submissions: {
        [problems[1]!.id]: {
          problemId: problems[1]!.id,
          language: 'python',
          sourceCode: 'print(1)',
          passedCases: problems[1]!.testCases.length,
          totalCases: problems[1]!.testCases.length,
          lastRunAt: '2026-12-29T08:10:00.000Z',
        },
      },
      startedAt: candidate.startedAt,
      completedAt: '2026-12-29T09:00:00.000Z',
    });
    expect(card.earnedMarks).toBe(40);
    expect(card.totalMarks).toBe(150);
    expect(card.percentage).toBe(26.67);
  });

  it('fills a blank report percentage from earned and total marks', () => {
    const normalized = normalizePlacementScorecard({
      candidate,
      startedAt: candidate.startedAt,
      completedAt: candidate.startedAt,
      totalElapsedSec: 0,
      totalMarks: 150,
      earnedMarks: 45,
      percentage: undefined as unknown as number,
      employabilityScore: 0,
      technicalRating: 0,
      communicationRating: 0,
      placementReadiness: 'Needs work',
      sections: [],
      strengths: [],
      weaknesses: [],
      recommendations: [],
    });
    expect(normalized.percentage).toBe(30);
  });

  it('accepts guest details and rejects incomplete ones', () => {
    expect(
      validateOpenLinkGuest({
        fullName: 'Ada Student',
        branch: 'Computer Science Engineering',
        year: 'III Year',
        email: 'ada@example.com',
      }),
    ).toBeNull();
    expect(validateOpenLinkGuest({ fullName: 'A', branch: 'Computer Science Engineering', year: 'III Year', email: 'ada@example.com' })).toBeTruthy();
    expect(guestRollForEmail('Ada@Example.com')).toBe(guestRollForEmail('ada@example.com'));
    expect(guestRollForEmail('ada@example.com')).toMatch(/^OL[0-9A-F]{12}$/);
  });

  it('lets an open-link ElevateX publish without a student roster', () => {
    expect(elevateXRequiresStudentRoster(true)).toBe(false);
    expect(elevateXRequiresStudentRoster(false)).toBe(true);
    expect(elevateXRequiresStudentRoster()).toBe(true);
  });

  it('formats local datetime-local values without shifting to UTC', () => {
    const value = localDateTimeValue(new Date(2026, 11, 29, 15, 7));
    expect(value).toBe('2026-12-29T15:07');
  });

  it('extends an open-link window that is shorter than the 90-minute paper', () => {
    const startsAt = new Date('2026-12-29T10:00:00.000Z');
    const endsAt = new Date('2026-12-29T11:00:00.000Z');
    const window = normalizeOpenLinkWindow(startsAt, endsAt);
    expect(window.endsAt.toISOString()).toBe('2026-12-29T11:30:00.000Z');
    expect(window.warning).toMatch(/90 minutes/);
  });

  it('assigns an id when a raw insert omits the primary key', () => {
    const row = withGeneratedInsertId({ title: 'Open link examination' });
    expect(String(row.id)).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
    expect(withGeneratedInsertId({ id: 'kept', title: 'x' }).id).toBe('kept');
  });

  it('keeps the student finish page free of marks and the individual report', async () => {
    const { readFileSync } = await import('node:fs');
    const page = readFileSync('app/placement/result/[attemptId]/page.tsx', 'utf8');
    expect(page).toContain('Thank you.');
    expect(page).not.toContain('ElevateXScorecardView');
    expect(page).not.toContain('Your examination report');
  });

  it('keeps an open-link window that already covers the paper', () => {
    const startsAt = new Date('2026-12-29T10:00:00.000Z');
    const endsAt = new Date('2026-12-29T14:00:00.000Z');
    const window = normalizeOpenLinkWindow(startsAt, endsAt);
    expect(window.endsAt.toISOString()).toBe(endsAt.toISOString());
    expect(window.warning).toBeUndefined();
  });
});
