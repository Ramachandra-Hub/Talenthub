import type { Question } from '@/lib/types';
import { forkRng, shuffleInPlace } from '@/lib/competitive-exam/seed-rng';
import { remixMcqOptions } from '@/lib/competitive-exam/question-factory';
import { technicalBitsMcqBank } from '@/lib/placement/technical-bits-mcq-bank';
import { OPEN_LINK_CODING_PROBLEMS } from '@/lib/placement/open-link-coding';
import type { ProgrammingProblem } from '@/lib/coding/sample-problems';

export const OPEN_LINK_MCQ_COUNT = 25;
export const OPEN_LINK_MCQ_MARKS = 2;
export const OPEN_LINK_SECTION_A_MARKS = OPEN_LINK_MCQ_COUNT * OPEN_LINK_MCQ_MARKS;
export const OPEN_LINK_CODING_COUNT = 8;
export const OPEN_LINK_EASY_CODING_COUNT = 3;
export const OPEN_LINK_MEDIUM_CODING_COUNT = 3;
export const OPEN_LINK_HARD_CODING_COUNT = 2;
export const OPEN_LINK_SECTION_B_MARKS = 100;
export const OPEN_LINK_TOTAL_MARKS = OPEN_LINK_SECTION_A_MARKS + OPEN_LINK_SECTION_B_MARKS;
export const OPEN_LINK_DURATION_MINUTES = 90;
export const OPEN_LINK_LANGUAGES = ['c', 'java', 'python'] as const;

const BLOCKED_TOPIC = /c\+\+|cpp|dbms|database/i;

function fourOptions(question: Question): boolean {
  return Array.isArray(question.options) && question.options.length === 4 && Boolean(question.correct_answer);
}

function allowedMcq(question: Question): boolean {
  const haystack = `${question.category_id} ${question.question_text} ${(question.tags ?? []).join(' ')}`;
  return fourOptions(question) && !BLOCKED_TOPIC.test(haystack);
}

function takeDifficulty(pool: Question[], difficulty: Question['difficulty'], count: number, rng: () => number): Question[] {
  const rows = pool.filter((question) => question.difficulty === difficulty);
  shuffleInPlace(rows, rng);
  return rows.slice(0, count);
}

/** 25 Technical Bits MCQs, mixed across easy, medium and difficult, jumbled for this exam. */
export function buildOpenLinkMcqs(seed: string): Question[] {
  const rng = forkRng(seed || 'open-link', 'technical-bits-mcq');
  const pool = technicalBitsMcqBank().filter(allowedMcq);
  const picked = [
    ...takeDifficulty(pool, 'easy', 8, rng),
    ...takeDifficulty(pool, 'medium', 10, rng),
    ...takeDifficulty(pool, 'hard', 7, rng),
  ];
  if (picked.length < OPEN_LINK_MCQ_COUNT) {
    const used = new Set(picked.map((question) => question.id));
    const rest = pool.filter((question) => !used.has(question.id));
    shuffleInPlace(rest, rng);
    picked.push(...rest.slice(0, OPEN_LINK_MCQ_COUNT - picked.length));
  }
  shuffleInPlace(picked, rng);
  return picked.slice(0, OPEN_LINK_MCQ_COUNT).map((question, index) => ({
    ...remixMcqOptions(question, rng),
    id: `open-mcq-${index + 1}`,
  }));
}

export function openLinkCodingProblems(seed = 'open-link'): ProgrammingProblem[] {
  const problems = OPEN_LINK_CODING_PROBLEMS.slice(0, OPEN_LINK_CODING_COUNT);
  const rng = forkRng(seed || 'open-link', 'technical-bits-coding');
  shuffleInPlace(problems, rng);
  return problems;
}

const LETTERS = ['A', 'B', 'C', 'D'];
// "All of the above" and similar options only make sense in their original place.
const FIXED_OPTION = /\b(all|none|both|neither)\b.*\b(above|these|them)\b|\bboth\s*\(?[a-d]\)?\s*(and|&)/i;

/**
 * The same paper in one student's own order: questions, options and programs are jumbled.
 * Ids never change, and grading rebuilds this exact order from the attempt id.
 */
export function openLinkPaperForAttempt(
  mcqs: Question[],
  programs: ProgrammingProblem[],
  attemptId: string,
): { mcqs: Question[]; programs: ProgrammingProblem[] } {
  const jumbled = mcqs.map((q) => {
    const options = (q.options?.length === 4 ? q.options : [q.option_a, q.option_b, q.option_c, q.option_d]).map((o) => String(o ?? ''));
    const correct = LETTERS.indexOf(String(q.correct_answer ?? '').trim().toUpperCase().charAt(0));
    if (correct < 0 || options.some((o) => FIXED_OPTION.test(o))) return q;
    const order = [0, 1, 2, 3];
    shuffleInPlace(order, forkRng(attemptId, `open-link-options:${q.id}`));
    const shown = order.map((i) => options[i]!);
    const at = order.indexOf(correct);
    return {
      ...q,
      options: shown,
      option_a: shown[0],
      option_b: shown[1],
      option_c: shown[2],
      option_d: shown[3],
      correct_answer: LETTERS[at]!,
      explanation: `Correct answer: (${LETTERS[at]}) ${shown[at]}`,
    };
  });
  shuffleInPlace(jumbled, forkRng(attemptId, 'open-link-mcq-order'));
  const jumbledPrograms = [...programs];
  shuffleInPlace(jumbledPrograms, forkRng(attemptId, 'open-link-program-order'));
  return { mcqs: jumbled, programs: jumbledPrograms };
}

export function openLinkProblemMarks(problem: ProgrammingProblem): number {
  if (typeof problem.marks === 'number' && problem.marks > 0) return problem.marks;
  if (problem.difficulty === 'Easy') return 5;
  if (problem.difficulty === 'Hard') return 20;
  return 15;
}
