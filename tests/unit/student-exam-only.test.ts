import { describe, expect, it } from 'vitest';
import { defaultRedirectForRole, isStudentExamOnlyBlockedPath } from '@/lib/roles';

describe('student exam-only portal', () => {
  it('sends students to the examination page after sign-in', () => {
    expect(defaultRedirectForRole('student')).toBe('/exams');
  });

  it('blocks ELEVATE-X and practice pages for students', () => {
    expect(isStudentExamOnlyBlockedPath('/home')).toBe(true);
    expect(isStudentExamOnlyBlockedPath('/dsa-arena')).toBe(true);
    expect(isStudentExamOnlyBlockedPath('/learning')).toBe(true);
    expect(isStudentExamOnlyBlockedPath('/leaderboard')).toBe(true);
    expect(isStudentExamOnlyBlockedPath('/achievements')).toBe(true);
    expect(isStudentExamOnlyBlockedPath('/profile')).toBe(true);
    expect(isStudentExamOnlyBlockedPath('/dashboard')).toBe(true);
  });

  it('keeps the assigned examination flow available', () => {
    expect(isStudentExamOnlyBlockedPath('/exams')).toBe(false);
    expect(isStudentExamOnlyBlockedPath('/tests/take/exam-1')).toBe(false);
    expect(isStudentExamOnlyBlockedPath('/tests/programming')).toBe(false);
    expect(isStudentExamOnlyBlockedPath('/tests/result/attempt-1')).toBe(false);
    expect(isStudentExamOnlyBlockedPath('/open-coding/exam-1')).toBe(false);
  });
});
