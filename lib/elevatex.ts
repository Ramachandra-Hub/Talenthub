/** ElevateX — Talent Challenge Exam (placement-readiness). RMSET uses separate branding. */

export const ELEVATEX_EXAM_NAME = 'ElevateX';
export const ELEVATEX_CHALLENGE_TITLE = 'ElevateX · Talent Challenge';
export const ELEVATEX_TAGLINE =
  'Industry-aligned talent challenge to identify Day-1-ready candidates for priority placements.';

export const ELEVATEX_SHORT_OBJECTIVE =
  'ElevateX identifies high-potential students for structured industry training and priority access to top job packages, internships, and hackathons — built around what recruiters expect from a Day-1 hire.';

export const ELEVATEX_REGISTRATION = {
  eligibility: 'Students on this exam\'s roster',
  timeSlots: 'Open to every roll number on the roster during the exam window',
  mode: 'Online',
  duration: 'As shown on your exam page',
  passingNote: 'Cutoff as announced by the Examination Cell',
} as const;

export const ELEVATEX_TEST_COMPONENTS = [
  {
    name: 'C Language Assessment',
    questions: '20 MCQs + 3 Coding Questions',
    description:
      'Fundamentals of C Programming, Variables, Data Types, Operators, Input/Output, Control Statements, Loops, Functions, Arrays, Strings, Pointers, Structures, File Handling, and Problem-Solving using C Programming',
  },
] as const;

/** Shown on the student instructions page after login. */
export const ELEVATEX_EXAM_INSTRUCTIONS = [
  'One attempt only — each student may submit ElevateX exactly once while it is live.',
  'Complete the assessment within the allotted time.',
  'Read every question carefully before answering.',
  'There is no negative marking unless otherwise announced by the Examination Cell.',
  'Proctoring — camera and tab monitoring (same as RMSET); violations may auto-submit your paper.',
  'Finish the assessment in one sitting. If your connection drops or the page reloads, reopen it in the same browser. The timer keeps running.',
  'After answering all questions, review your responses and click Submit Test to complete your assessment.',
] as const;

export const ELEVATEX_MODULE_KEY = 'placement_full' as const;

/** Canonical test id — one completed ElevateX attempt per student (all branches). */
export const ELEVATEX_TEST_ID = ELEVATEX_MODULE_KEY;

export function isElevateXModule(moduleKey: string | undefined | null): boolean {
  return moduleKey === ELEVATEX_MODULE_KEY;
}

/** Legacy rows used `placement-{department}`; treat those as the same exam. */
export function isElevateXTestId(testId: string | null | undefined): boolean {
  const id = String(testId ?? '').trim().toLowerCase();
  if (!id) return false;
  if (id === ELEVATEX_TEST_ID) return true;
  return id.startsWith('placement-');
}

/** ElevateX attempt ids are name-based (version 5) UUIDs; every other attempt is version 4. */
export function isScopedElevateXAttemptId(id: unknown): boolean {
  return typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-/i.test(id.trim());
}

/** ElevateX attempts may only be written through /api/student/elevatex/attempt. */
export function isLegacyElevateXWrite(body: { testId?: unknown; testName?: unknown; answers?: unknown; attemptId?: unknown }): boolean {
  if (isElevateXTestId(String(body.testId ?? '')) || isScopedElevateXAttemptId(body.attemptId)) return true;
  if (isElevateXAttemptTitle(String(body.testName ?? '')) && !/^[0-9a-f]{8}-/i.test(String(body.testId ?? ''))) return true;
  return (body.answers as { _type?: unknown } | null | undefined)?._type === 'elevatex_scorecard_v1';
}

export function isElevateXAttemptTitle(title: string | null | undefined): boolean {
  return /\belevatex\b/i.test(String(title ?? ''));
}
