import { executeCode } from '@/lib/coding/execute';
import { outputsMatch } from '@/lib/coding/sample-problems';
import type { CodingLanguageId } from '@/lib/coding/languages';
import { OPEN_LINK_LANGUAGES } from '@/lib/placement/open-link-paper';
import { buildOpenLinkScorecard } from '@/lib/placement/open-link-scoring';
import type {
  PlacementCandidate,
  PlacementCodingSubmission,
  PlacementMcqAnswerMap,
  PlacementScorecard,
} from '@/lib/placement/types';
import type { Question } from '@/lib/types';
import type { ProgrammingProblem } from '@/lib/coding/sample-problems';

const ALLOWED = new Set<string>(OPEN_LINK_LANGUAGES);

function asLanguage(value: unknown): CodingLanguageId {
  const raw = String(value ?? 'c').toLowerCase();
  return (ALLOWED.has(raw) ? raw : 'c') as CodingLanguageId;
}

async function gradeProgram(
  problem: ProgrammingProblem,
  submission: PlacementCodingSubmission | undefined,
): Promise<PlacementCodingSubmission | undefined> {
  if (!submission?.sourceCode?.trim()) return submission;
  const language = asLanguage(submission.language);
  let passed = 0;
  try {
    for (const test of problem.testCases) {
      const result = await executeCode(language, submission.sourceCode, test.input);
      const ok =
        result.engine !== 'fallback' &&
        (result.exitCode === 0 || result.exitCode === undefined) &&
        outputsMatch(result.stdout ?? '', test.expectedOutput);
      if (ok) passed += 1;
    }
    return {
      ...submission,
      language,
      passedCases: passed,
      totalCases: problem.testCases.length,
      lastRunAt: new Date().toISOString(),
    };
  } catch {
    // Keep the in-exam case counts if the judge is briefly unavailable.
    return {
      ...submission,
      language,
      totalCases: submission.totalCases || problem.testCases.length,
    };
  }
}

export type OpenLinkAnswerPayload = {
  mcqAnswers?: PlacementMcqAnswerMap;
  coding?: Record<string, PlacementCodingSubmission>;
};

export function readOpenLinkAnswers(raw: unknown): OpenLinkAnswerPayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  const mcqAnswers =
    row.mcqAnswers && typeof row.mcqAnswers === 'object'
      ? (row.mcqAnswers as PlacementMcqAnswerMap)
      : undefined;
  const coding =
    row.coding && typeof row.coding === 'object'
      ? (row.coding as Record<string, PlacementCodingSubmission>)
      : undefined;
  if (!mcqAnswers && !coding) return null;
  return { mcqAnswers, coding };
}

/** Re-score an open-link attempt from the frozen paper and the submitted answers. */
export async function gradeOpenLinkAttempt(input: {
  candidate: PlacementCandidate;
  questions: Question[];
  problems: ProgrammingProblem[];
  answers: OpenLinkAnswerPayload;
  startedAt: string;
}): Promise<PlacementScorecard> {
  const submissions: Record<string, PlacementCodingSubmission> = {};
  for (const problem of input.problems) {
    const graded = await gradeProgram(problem, input.answers.coding?.[problem.id]);
    if (graded) submissions[problem.id] = graded;
  }
  return buildOpenLinkScorecard({
    candidate: input.candidate,
    questions: input.questions,
    answers: input.answers.mcqAnswers ?? {},
    problems: input.problems,
    submissions,
    startedAt: input.startedAt,
  });
}
