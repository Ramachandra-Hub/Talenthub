import { ELEVATEX_TEST_ID } from '@/lib/elevatex';
import type { ProgrammingProblem } from '@/lib/coding/sample-problems';
import type { PlacementSectionId, PlacementTechnicalFormat } from '@/lib/placement/types';

export type ElevateXAttemptStatus = {
  completed: boolean;
  /** Whether the authenticated student has access to the selected live schedule. */
  examWindowOpen?: boolean;
  attemptId?: string;
  score?: number;
  completedAt?: string | null;
  /** True when the status API could not be reached — do not allow a new attempt. */
  statusError?: boolean;
  /** Server-resolved from admin config (students cannot override). */
  technicalFormat?: PlacementTechnicalFormat;
  enabledSections?: PlacementSectionId[];
  examTotalMarks?: number;
  examDurationSec?: number;
  programmingDefaultLanguage?: 'c' | 'python';
  programmingProblemCount?: number;
  programmingProblems?: ProgrammingProblem[];
  departmentId?: string;
};

export function getElevateXTestId(): string {
  return ELEVATEX_TEST_ID;
}

export async function fetchElevateXAttemptStatus(
  rollNumber?: string,
): Promise<ElevateXAttemptStatus> {
  try {
    const query = new URLSearchParams();
    query.set('scheduleId', new URLSearchParams(window.location.search).get('scheduleId') ?? '');
    if (rollNumber) query.set('rollNumber', rollNumber);
    const res = await fetch(`/api/student/elevatex/attempt-status?${query}`, {
      credentials: 'include',
      cache: 'no-store',
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return { completed: false, statusError: true };
    return (await res.json()) as ElevateXAttemptStatus;
  } catch {
    return { completed: false, statusError: true };
  }
}
