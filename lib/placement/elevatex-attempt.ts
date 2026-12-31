import { ELEVATEX_TEST_ID } from '@/lib/elevatex';
import { COLLEGE } from '@/lib/college-brand';
import type { ProgrammingProblem } from '@/lib/coding/sample-problems';
import { defaultTechnicalFormatForDepartment, findDepartment } from '@/lib/placement/config';
import { buildElevateXCandidateFromStudent, type StudentElevateXProfile } from '@/lib/placement/student-candidate';
import { buildPlacementSession, loadAttemptDraft, repairPlacementSession, syncSessionTimer } from '@/lib/placement/session';
import type {
  PlacementCodingSubmission,
  PlacementMcqAnswerMap,
  PlacementSectionId,
  PlacementSession,
  PlacementTechnicalFormat,
} from '@/lib/placement/types';

export type SavedOpenLinkAnswers = {
  mcqAnswers?: PlacementMcqAnswerMap;
  coding?: Record<string, PlacementCodingSubmission>;
};

/** The answers of an open-link session in the shape the server stores and grades. */
export function openLinkAnswersFromSession(session: PlacementSession): Required<SavedOpenLinkAnswers> | null {
  if (!session.candidate.openLinkPaper && !session.fixedMcqs?.length) return null;
  const technical = session.sectionStates.technical;
  const programming = session.sectionStates.programming;
  return {
    mcqAnswers: technical?.kind === 'technical' ? technical.mcq?.answers ?? {} : {},
    coding: programming?.kind === 'coding' ? programming.submissions : {},
  };
}

function restoreSavedAnswers(session: PlacementSession, saved: SavedOpenLinkAnswers | undefined): PlacementSession {
  if (!saved) return session;
  const states = { ...session.sectionStates };
  const technical = states.technical;
  if (technical?.kind === 'technical' && technical.mcq && saved.mcqAnswers) {
    states.technical = { ...technical, mcq: { ...technical.mcq, answers: { ...saved.mcqAnswers } } };
  }
  const programming = states.programming;
  if (programming?.kind === 'coding' && saved.coding) {
    states.programming = { ...programming, submissions: { ...saved.coding } };
  }
  return { ...session, sectionStates: states };
}
import { fetchSubmitWithRetry, fetchWithTimeout } from '@/lib/submit-with-retry';

export type ElevateXAttemptStatus = {
  completed: boolean;
  /** Whether this student may take the exam now (window open, or their attempt is still running). */
  examWindowOpen?: boolean;
  inProgress?: boolean;
  attemptId?: string;
  elapsedSec?: number;
  completedAt?: string | null;
  /** True when the status API could not be reached — do not allow a new attempt. */
  statusError?: boolean;
  signedOut?: boolean;
  candidate?: {
    userId: string;
    fullName: string;
    hallTicket: string;
    collegeName: string | null;
    email?: string | null;
    branch?: string | null;
    year?: string | null;
    examTitle: string;
  };
  proctor?: { sessionId: string; autoSubmitted: boolean; violations: Array<{ type: string; at: string }> };
  /** Server-resolved from admin config (students cannot override). */
  technicalFormat?: PlacementTechnicalFormat;
  enabledSections?: PlacementSectionId[];
  examTotalMarks?: number;
  examDurationSec?: number;
  programmingDefaultLanguage?: 'c' | 'python';
  programmingProblemCount?: number;
  programmingProblems?: ProgrammingProblem[];
  mcqQuestions?: import('@/lib/types').Question[];
  openLinkPaper?: boolean;
  /** Answers autosaved on the server, used when this device has no draft. */
  savedAnswers?: SavedOpenLinkAnswers;
  customPaper?: import('@/lib/exams/custom-open-paper').CustomPaperMeta;
  /** False only when this student joined with the no-camera open link. */
  cameraRequired?: boolean;
  departmentId?: string;
  /** Present only on exams that offer some branches a second attempt. */
  retake?: 'available' | 'used' | 'none';
};

export function getElevateXTestId(): string {
  return ELEVATEX_TEST_ID;
}

export function currentElevateXScheduleId(): string {
  return new URLSearchParams(window.location.search).get('scheduleId') ?? '';
}

async function statusFrom(res: Response): Promise<ElevateXAttemptStatus> {
  if (res.status === 401) return { completed: false, statusError: true, signedOut: true };
  if (res.status === 403) return { completed: false, examWindowOpen: false };
  if (!res.ok) return { completed: false, statusError: true };
  return (await res.json()) as ElevateXAttemptStatus;
}

const retry = { attempts: 4, baseDelayMs: 1000, maxDelayMs: 6000, resilient: true };

function postAttempt(payload: Record<string, unknown>, timeoutMs = 20_000) {
  return fetchWithTimeout(
    '/api/student/elevatex/attempt',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scheduleId: currentElevateXScheduleId(), ...payload }),
    },
    timeoutMs,
  );
}

export async function fetchElevateXAttemptStatus(): Promise<ElevateXAttemptStatus> {
  try {
    const query = new URLSearchParams({ scheduleId: currentElevateXScheduleId() });
    return await statusFrom(await fetchSubmitWithRetry(() => fetchWithTimeout(`/api/student/elevatex/attempt-status?${query}`), retry));
  } catch {
    return { completed: false, statusError: true };
  }
}

export async function startElevateXAttempt(retake = false): Promise<ElevateXAttemptStatus> {
  try {
    return await statusFrom(await fetchSubmitWithRetry(() => postAttempt({ action: 'start', ...(retake ? { retake: true } : {}) }), retry));
  } catch {
    return { completed: false, statusError: true };
  }
}

export async function saveElevateXProgress(payload: {
  attemptId: string;
  scorePercent: number;
  currentSectionIndex: number;
  proctor: Record<string, unknown>;
  openLink?: SavedOpenLinkAnswers;
}): Promise<{ completed?: boolean; saved?: boolean }> {
  try {
    const res = await postAttempt({ action: 'progress', ...payload }, 15_000);
    return res.ok ? ((await res.json()) as { completed?: boolean; saved?: boolean }) : {};
  } catch {
    return {};
  }
}

export type ElevateXSubmitResult =
  | { ok: true; attemptId: string }
  | { ok: false; retryable: boolean; signedOut?: boolean; error: string };

const OFFLINE = 'Could not reach the server. Your answers are saved on this device. Check your internet connection and submit again.';

/** Succeeds only when the server confirms the attempt is stored. */
export async function submitElevateXAttempt(
  attemptId: string,
  answers: Record<string, unknown>,
  reason: string,
): Promise<ElevateXSubmitResult> {
  try {
    const res = await fetchSubmitWithRetry(() => postAttempt({ action: 'submit', attemptId, answers, reason }, 30_000), {
      attempts: 8,
      baseDelayMs: 1500,
      maxDelayMs: 15_000,
      resilient: true,
    });
    const json = (await res.json().catch(() => ({}))) as { ok?: boolean; attemptId?: string; error?: string };
    if (res.ok && json.ok && json.attemptId) return { ok: true, attemptId: json.attemptId };
    if (res.status === 401) {
      return {
        ok: false,
        retryable: true,
        signedOut: true,
        error: 'Your sign-in expired. Your answers are saved on this device. Sign in again on this same browser to finish submitting.',
      };
    }
    if ([400, 403, 409, 413].includes(res.status)) {
      return { ok: false, retryable: false, error: json.error || 'This attempt can no longer be submitted. Contact your exam coordinator.' };
    }
    return { ok: false, retryable: true, error: OFFLINE };
  } catch {
    return { ok: false, retryable: true, error: OFFLINE };
  }
}

export function profileFromStatus(status: ElevateXAttemptStatus): StudentElevateXProfile | null {
  if (!status.candidate) return null;
  const departmentId = status.departmentId ?? 'cse';
  return {
    fullName: status.candidate.fullName,
    hallTicket: status.candidate.hallTicket,
    departmentId,
    departmentName: findDepartment(departmentId)?.name ?? 'Computer Science Engineering',
    collegeName: status.candidate.collegeName?.trim() || COLLEGE.shortName,
    email: status.candidate.email ?? null,
    branch: status.candidate.branch ?? null,
    year: status.candidate.year ?? null,
  };
}

/** Resume this device's draft of the attempt, or rebuild the same paper. */
export function sessionFromStatus(status: ElevateXAttemptStatus): PlacementSession | null {
  const profile = profileFromStatus(status);
  if (!profile || !status.attemptId || !status.inProgress) return null;
  const format =
    status.technicalFormat ?? defaultTechnicalFormatForDepartment(profile.departmentId);
  const startedAt = new Date(Date.now() - (status.elapsedSec ?? 0) * 1000).toISOString();
  const scheduleId = currentElevateXScheduleId();
  const problems = status.programmingProblems ?? [];

  const draft = loadAttemptDraft(status.attemptId);
  if (draft) {
    return syncSessionTimer(
      repairPlacementSession({
        ...draft,
        submitted: false,
        programmingProblemBank: problems.length ? problems : draft.programmingProblemBank,
        fixedMcqs: status.mcqQuestions?.length ? status.mcqQuestions : draft.fixedMcqs,
        activeSectionIds: status.enabledSections?.length ? status.enabledSections : draft.activeSectionIds,
        candidate: {
          ...draft.candidate,
          fullName: status.candidate?.fullName ?? draft.candidate.fullName,
          hallTicket: status.candidate?.hallTicket ?? draft.candidate.hallTicket,
          email: status.candidate?.email ?? draft.candidate.email,
          branch: status.candidate?.branch ?? draft.candidate.branch,
          year: status.candidate?.year ?? draft.candidate.year,
          scheduleId,
          startedAt,
          technicalFormat: format,
          enabledSections: status.enabledSections ?? draft.candidate.enabledSections,
          examTotalMarks: status.examTotalMarks ?? draft.candidate.examTotalMarks,
          examDurationSec: status.examDurationSec ?? draft.candidate.examDurationSec,
          programmingDefaultLanguage: status.programmingDefaultLanguage ?? draft.candidate.programmingDefaultLanguage,
          openLinkPaper: status.openLinkPaper ?? draft.candidate.openLinkPaper,
          customPaper: status.customPaper ?? draft.candidate.customPaper,
        },
      }),
    );
  }

  const candidate = buildElevateXCandidateFromStudent(profile, {
    technicalFormat: format,
    enabledSections: status.enabledSections,
    examTotalMarks: status.examTotalMarks,
    examDurationSec: status.examDurationSec,
    programmingDefaultLanguage: status.programmingDefaultLanguage ?? 'c',
  });
  if (status.openLinkPaper) candidate.openLinkPaper = true;
  if (status.customPaper) {
    candidate.customPaper = status.customPaper;
    candidate.examName = status.candidate?.examTitle;
  }
  // The same attempt always rebuilds the same questions.
  Object.assign(candidate, { scheduleId, startedAt, seed: status.attemptId, attemptId: status.attemptId });
  return syncSessionTimer(
    restoreSavedAnswers(
      buildPlacementSession(candidate, {
        enabledSections: status.enabledSections,
        examDurationSec: status.examDurationSec,
        programmingProblems: problems,
        fixedMcqs: status.mcqQuestions,
        programmingCount: problems.length || undefined,
      }),
      status.openLinkPaper ? status.savedAnswers : undefined,
    ),
  );
}
