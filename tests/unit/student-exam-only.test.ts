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

  it('allows the ElevateX paper and result while blocking the hub', () => {
    for (const path of ['/placement/assessment', '/placement/take', '/placement/result/attempt-1']) {
      expect(isStudentExamOnlyBlockedPath(path)).toBe(false);
    }
    for (const path of ['/placement', '/placement/practice', '/placement/take/other']) {
      expect(isStudentExamOnlyBlockedPath(path)).toBe(true);
    }
  });

  it('keeps the assigned examination flow available', () => {
    expect(isStudentExamOnlyBlockedPath('/exams')).toBe(false);
    expect(isStudentExamOnlyBlockedPath('/tests/take/exam-1')).toBe(false);
    expect(isStudentExamOnlyBlockedPath('/tests/programming')).toBe(false);
    expect(isStudentExamOnlyBlockedPath('/tests/result/attempt-1')).toBe(false);
    expect(isStudentExamOnlyBlockedPath('/open-coding/exam-1')).toBe(false);
  });
});
