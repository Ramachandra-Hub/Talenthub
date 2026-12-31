import {
  canFinishElevateX,
  type AssignedElevateX,
  type ElevateXAttemptState,
} from '@/lib/elevatex/assigned-window';
import type { ElevateXAttemptStatus } from '@/lib/placement/elevatex-attempt';
import { OPEN_LINK_DRAFT_KEY } from '@/lib/elevatex/open-link-grading-queue';

export const NO_STORE = { 'Cache-Control': 'private, no-store' };

/** What the student's browser may know about their attempt. Scores stay in the admin portal. */
export function elevateXStatusPayload(
  exam: AssignedElevateX,
  attempt: ElevateXAttemptState | null,
): ElevateXAttemptStatus {
  const candidate = {
    userId: exam.userId,
    fullName: exam.fullName,
    hallTicket: exam.rollNumber,
    collegeName: exam.college,
    email: exam.email,
    branch: exam.branch,
    year: exam.year,
    examTitle: exam.title,
  };
  const base = {
    departmentId: exam.departmentId,
    candidate,
    ...(exam.retake ? { retake: exam.retake.active ? ('used' as const) : exam.retake.allowed ? ('available' as const) : ('none' as const) } : {}),
  };

  if (attempt?.completed && !(attempt.autoClosed && canFinishElevateX(exam, attempt))) {
    return {
      ...base,
      ...(exam.retake?.allowed ? { cameraRequired: exam.cameraRequired !== false, examDurationSec: exam.config.examDurationSec } : {}),
      completed: true,
      examWindowOpen: false,
      inProgress: false,
      attemptId: attempt.id,
      completedAt: attempt.completedAt?.toISOString() ?? null,
    };
  }

  const inProgress = canFinishElevateX(exam, attempt);
  if (!exam.windowOpen && !inProgress) return { ...base, completed: false, examWindowOpen: false, inProgress: false };

  const c = exam.config;
  const proctor = (attempt?.answers.__proctor ?? {}) as {
    sessionId?: string;
    autoSubmitted?: boolean;
    violations?: Array<{ type: string; at: string }>;
  };
  return {
    ...base,
    completed: false,
    examWindowOpen: inProgress || (!attempt && exam.windowOpen),
    inProgress,
    attemptId: attempt ? attempt.id : undefined,
    // Elapsed time comes from the server clock so a wrong device clock cannot shift the timer.
    elapsedSec: attempt ? Math.max(0, Math.floor((Date.now() - attempt.startedAt.getTime()) / 1000)) : 0,
    proctor: attempt
      ? { sessionId: proctor.sessionId ?? '', autoSubmitted: proctor.autoSubmitted === true, violations: proctor.violations ?? [] }
      : undefined,
    technicalFormat: c.technicalFormat,
    enabledSections: c.enabledSections,
    examTotalMarks: c.examTotalMarks,
    examDurationSec: c.examDurationSec,
    programmingDefaultLanguage: c.programmingDefaultLanguage,
    programmingProblemCount: c.programmingProblems.length,
    openLinkPaper: c.paper === 'open-link',
    savedAnswers:
      attempt && c.paper === 'open-link'
        ? (attempt.answers[OPEN_LINK_DRAFT_KEY] as ElevateXAttemptStatus['savedAnswers'] | undefined)
        : undefined,
    cameraRequired: exam.cameraRequired !== false,
    customPaper: c.customPaper,
    // Questions are released only once the attempt has started.
    programmingProblems: attempt && c.enabledSections.includes('programming') ? c.programmingProblems : [],
    mcqQuestions:
      attempt && c.paper === 'open-link'
        ? c.customPaper || c.jumblePerStudent
          ? // The answer key stays on the server, which does the scoring.
            c.mcqQuestions.map((q) => ({ ...q, correct_answer: '', explanation: null }))
          : c.mcqQuestions
        : [],
  };
}
