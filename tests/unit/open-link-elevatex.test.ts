import { describe, expect, it } from 'vitest';
import { buildOpenLinkMcqs, OPEN_LINK_CODING_COUNT, OPEN_LINK_MCQ_COUNT, openLinkCodingProblems } from '@/lib/placement/open-link-paper';
import { guestRollForEmail, validateOpenLinkGuest } from '@/lib/exams/open-link-guest';

describe('open-link ElevateX paper', () => {
  it('builds 50 MCQs from basic to advanced and 5 coding problems', () => {
    const questions = buildOpenLinkMcqs('exam-seed');
    expect(questions).toHaveLength(OPEN_LINK_MCQ_COUNT);
    const rank = { easy: 0, medium: 1, hard: 2 };
    for (let i = 1; i < questions.length; i++) {
      expect(rank[questions[i]!.difficulty]).toBeGreaterThanOrEqual(rank[questions[i - 1]!.difficulty]);
    }
    expect(new Set(questions.map((q) => q.question_text)).size).toBe(OPEN_LINK_MCQ_COUNT);
    expect(buildOpenLinkMcqs('exam-seed').map((q) => q.question_text)).toEqual(questions.map((q) => q.question_text));

    const problems = openLinkCodingProblems();
    expect(problems).toHaveLength(OPEN_LINK_CODING_COUNT);
    expect(problems.map((p) => p.difficulty)).toEqual(['Easy', 'Easy', 'Medium', 'Medium', 'Hard']);
    expect(problems.every((p) => p.testCases.length >= 3)).toBe(true);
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
});
