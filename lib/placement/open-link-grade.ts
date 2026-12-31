import { executeCode } from '@/lib/coding/execute';
import { outputsMatch } from '@/lib/coding/sample-problems';
import { CODING_LANGUAGES, type CodingLanguageId } from '@/lib/coding/languages';
import { forkRng } from '@/lib/competitive-exam/seed-rng';
import { OPEN_LINK_LANGUAGES } from '@/lib/placement/open-link-paper';
import { buildOpenLinkScorecard, type OpenLinkCodingGradeMeta } from '@/lib/placement/open-link-scoring';
import type { CustomPaperMeta } from '@/lib/exams/custom-open-paper';
import type {
  PlacementCandidate,
  PlacementCodingSubmission,
  PlacementMcqAnswerMap,
  PlacementScorecard,
} from '@/lib/placement/types';
import type { Question } from '@/lib/types';
import type { ProgrammingProblem } from '@/lib/coding/sample-problems';

const ALLOWED = [...OPEN_LINK_LANGUAGES, 'cpp'] as string[];
const MAX_SOURCE_CHARS = 20_000;

function asLanguage(value: unknown, custom?: CustomPaperMeta): CodingLanguageId {
  const raw = String(value ?? '').toLowerCase();
  const allowed: string[] = custom ? custom.languages : ALLOWED;
  return (allowed.includes(raw) ? raw : allowed[0] ?? 'c') as CodingLanguageId;
}

const squash = (s: string) => s.replace(/\s+/g, '');
const STUBS = new Set(CODING_LANGUAGES.map((l) => squash(l.stub)));

/** The untouched starter code in the editor is not an answer. */
export function isStarterCode(source: string): boolean {
  return STUBS.has(squash(source));
}

/** Thrown when the code runner, not the student's program, failed. */
export class CodeRunnerUnavailableError extends Error {}

async function gradeProgram(
  problem: ProgrammingProblem,
  submission: PlacementCodingSubmission,
): Promise<{ submission: PlacementCodingSubmission; meta: OpenLinkCodingGradeMeta }> {
  let passed = 0;
  let compileOk = true;
  let hadCompileError = false;
  let hadRuntimeError = false;
  let maxRuntimeMs = 0;
  for (const test of problem.testCases) {
    let result = await executeCode(submission.language, submission.sourceCode, test.input);
    for (let retry = 1; result.engine === 'fallback' && retry <= 2; retry += 1) {
      await new Promise((r) => setTimeout(r, process.env.NODE_ENV === 'test' ? 0 : retry * 3000));
      result = await executeCode(submission.language, submission.sourceCode, test.input);
    }
    if (result.engine === 'fallback') throw new CodeRunnerUnavailableError(result.stderr || 'Code runner unavailable');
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
      // A program that hangs once will hang again.
      if (/time limit|timed out|timeout/i.test(err)) break;
      // Python reports syntax errors at run time; every other case would fail the same way.
      if (/^\s*(SyntaxError|IndentationError|TabError)\b/m.test(String(result.stderr ?? ''))) break;
      continue;
    }
    if (outputsMatch(result.stdout ?? '', test.expectedOutput)) passed += 1;
  }
  return {
    submission: {
      ...submission,
      passedCases: passed,
      totalCases: problem.testCases.length,
      lastRunAt: new Date().toISOString(),
    },
    meta: { compileOk, hadCompileError, hadRuntimeError, maxRuntimeMs },
  };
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

/** Order used by browsers that still rename programs to placement-prog-N. */
function legacyOrder(seed: string, problems: ProgrammingProblem[]): string[] {
  const rng = forkRng(seed, 'elevatex-programming-pick');
  const pool = problems.map((p) => p.id);
  const order: string[] = [];
  while (pool.length) order.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]!);
  return order;
}

/** Keep only answers that belong to this paper, and drop any score the browser claimed. */
export function cleanOpenLinkAnswers(
  questions: Question[],
  problems: ProgrammingProblem[],
  answers: OpenLinkAnswerPayload,
  seed: string,
  custom?: CustomPaperMeta,
): Required<OpenLinkAnswerPayload> {
  const mcqAnswers: PlacementMcqAnswerMap = {};
  for (const q of questions) {
    const value = String(answers.mcqAnswers?.[q.id] ?? '').trim().toUpperCase();
    if (/^[ABCD]$/.test(value)) mcqAnswers[q.id] = value;
  }
  const given = answers.coding ?? {};
  const byId = new Map<string, unknown>();
  if (!custom && Object.keys(given).some((k) => k.startsWith('placement-prog-'))) {
    legacyOrder(seed, problems).forEach((id, i) => byId.set(id, given[`placement-prog-${i + 1}`]));
  }
  const coding: Record<string, PlacementCodingSubmission> = {};
  for (const problem of problems) {
    const row = (Object.hasOwn(given, problem.id) ? given[problem.id] : byId.get(problem.id)) as
      | Partial<PlacementCodingSubmission>
      | undefined;
    const sourceCode = typeof row?.sourceCode === 'string' ? row.sourceCode.replace(/\u0000/g, '').trim().slice(0, MAX_SOURCE_CHARS) : '';
    if (!sourceCode || isStarterCode(sourceCode)) continue;
    coding[problem.id] = {
      problemId: problem.id,
      language: asLanguage(row?.language, custom),
      sourceCode,
      passedCases: 0,
      totalCases: problem.testCases.length,
      lastRunAt: '',
    };
  }
  return { mcqAnswers, coding };
}

type GradeInput = {
  candidate: PlacementCandidate;
  questions: Question[];
  problems: ProgrammingProblem[];
  answers: OpenLinkAnswerPayload;
  startedAt: string;
  completedAt?: string;
  custom?: CustomPaperMeta;
};

/** Score the MCQs now and keep the code for grading after the submission is stored. */
export function provisionalOpenLinkScorecard(input: GradeInput): {
  card: PlacementScorecard;
  answers: Required<OpenLinkAnswerPayload>;
  needsGrading: boolean;
} {
  const answers = cleanOpenLinkAnswers(input.questions, input.problems, input.answers, input.candidate.seed, input.custom);
  const needsGrading = Object.keys(answers.coding).length > 0;
  const card = buildOpenLinkScorecard({
    candidate: input.candidate,
    questions: input.questions,
    answers: answers.mcqAnswers,
    problems: input.problems,
    submissions: answers.coding,
    startedAt: input.startedAt,
    completedAt: input.completedAt,
    custom: input.custom,
    gradingPending: needsGrading,
  });
  return { card, answers, needsGrading };
}

/** Re-score an open-link attempt from the frozen paper and the submitted answers. */
export async function gradeOpenLinkAttempt(input: GradeInput): Promise<PlacementScorecard> {
  const answers = cleanOpenLinkAnswers(input.questions, input.problems, input.answers, input.candidate.seed, input.custom);
  const submissions: Record<string, PlacementCodingSubmission> = {};
  const gradeMeta: Record<string, OpenLinkCodingGradeMeta> = {};
  for (const problem of input.problems) {
    const given = answers.coding[problem.id];
    if (!given) continue;
    const graded = await gradeProgram(problem, given);
    submissions[problem.id] = graded.submission;
    gradeMeta[problem.id] = graded.meta;
  }
  return buildOpenLinkScorecard({
    candidate: input.candidate,
    questions: input.questions,
    answers: answers.mcqAnswers,
    problems: input.problems,
    submissions,
    gradeMeta,
    startedAt: input.startedAt,
    completedAt: input.completedAt,
    custom: input.custom,
  });
}
