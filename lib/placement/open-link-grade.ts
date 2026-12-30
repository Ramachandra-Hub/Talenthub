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

const ALLOWED = new Set<string>([...OPEN_LINK_LANGUAGES, 'cpp']);

function asLanguage(value: unknown): CodingLanguageId {
  const raw = String(value ?? 'c').toLowerCase();
  return (ALLOWED.has(raw) ? raw : 'c') as CodingLanguageId;
}

async function gradeProgram(
  problem: ProgrammingProblem,
  submission: PlacementCodingSubmission | undefined,
): Promise<{
  submission?: PlacementCodingSubmission;
  meta?: { compileOk: boolean; hadCompileError: boolean; hadRuntimeError: boolean; maxRuntimeMs?: number };
}> {
  if (!submission?.sourceCode?.trim()) return { submission };
  const language = asLanguage(submission.language);
  let passed = 0;
  let compileOk = true;
  let hadCompileError = false;
  let hadRuntimeError = false;
  let maxRuntimeMs = 0;
  try {
    for (const test of problem.testCases) {
      const result = await executeCode(language, submission.sourceCode, test.input);
      maxRuntimeMs = Math.max(maxRuntimeMs, result.runtimeMs ?? 0);
      const err = `${result.stderr ?? ''} ${result.stdout ?? ''}`.toLowerCase();
      const compileFailed =
        result.exitCode !== 0 &&
        !String(result.stdout ?? '').trim() &&
        (err.includes('error:') ||
          err.includes('compilation') ||
          err.includes('cannot find symbol') ||
          err.includes('syntax error'));
      if (compileFailed) {
        compileOk = false;
        hadCompileError = true;
        break;
      }
      if (result.exitCode !== 0) {
        compileOk = false;
        hadRuntimeError = true;
        continue;
      }
      const ok = result.engine !== 'fallback' && outputsMatch(result.stdout ?? '', test.expectedOutput);
      if (ok) passed += 1;
    }
    return {
      submission: {
        ...submission,
        language,
        passedCases: passed,
        totalCases: problem.testCases.length,
        lastRunAt: new Date().toISOString(),
      },
      meta: { compileOk, hadCompileError, hadRuntimeError, maxRuntimeMs },
    };
  } catch {
    return {
      submission: {
        ...submission,
        language,
        totalCases: submission.totalCases || problem.testCases.length,
      },
      meta: { compileOk: false, hadCompileError: true, hadRuntimeError: false, maxRuntimeMs },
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
  const gradeMeta: Record<string, { compileOk: boolean; hadCompileError: boolean; hadRuntimeError: boolean; maxRuntimeMs?: number }> = {};
  for (const problem of input.problems) {
    const graded = await gradeProgram(problem, input.answers.coding?.[problem.id]);
    if (graded.submission) submissions[problem.id] = graded.submission;
    if (graded.meta) gradeMeta[problem.id] = graded.meta;
  }
  return buildOpenLinkScorecard({
    candidate: input.candidate,
    questions: input.questions,
    answers: input.answers.mcqAnswers ?? {},
    problems: input.problems,
    submissions,
    gradeMeta,
    startedAt: input.startedAt,
  });
}
