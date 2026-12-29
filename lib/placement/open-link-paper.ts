import type { Question } from '@/lib/types';
import { makeMcq } from '@/lib/competitive-exam/question-factory';
import { cLanguageMcqBank } from '@/lib/placement/c-language-mcq-bank';
import { OPEN_LINK_CODING_PROBLEMS } from '@/lib/placement/open-link-coding';
import type { ProgrammingProblem } from '@/lib/coding/sample-problems';

export const OPEN_LINK_MCQ_COUNT = 30;
export const OPEN_LINK_MCQ_MARKS = 2;
export const OPEN_LINK_SECTION_A_MARKS = OPEN_LINK_MCQ_COUNT * OPEN_LINK_MCQ_MARKS;
export const OPEN_LINK_CODING_COUNT = 6;
export const OPEN_LINK_SECTION_B_MARKS = 90;
export const OPEN_LINK_TOTAL_MARKS = OPEN_LINK_SECTION_A_MARKS + OPEN_LINK_SECTION_B_MARKS;
export const OPEN_LINK_DURATION_MINUTES = 90;
export const OPEN_LINK_LANGUAGES = ['c', 'cpp', 'java', 'python'] as const;

const RANK = { easy: 0, medium: 1, hard: 2 } as const;

/** Extra technical MCQs so the open-link paper can freeze 30 four-option questions. */
const OPEN_LINK_EXTRA_MCQS: Question[] = [
  ['Which operator gives the remainder of integer division in C?', ['/', '%', '//', '**'], 'B', 'easy'],
  ['What is the size of a char in standard C?', ['1 byte', '2 bytes', '4 bytes', '8 bytes'], 'A', 'easy'],
  ['Which loop checks the condition after the body executes at least once?', ['for', 'while', 'do-while', 'if'], 'C', 'easy'],
  ['What does && represent in C?', ['bitwise AND', 'logical AND', 'address of', 'logical OR'], 'B', 'easy'],
  ['Which keyword exits the nearest loop immediately?', ['continue', 'break', 'return', 'goto'], 'B', 'easy'],
  ['An array index in C starts at which value?', ['0', '1', '-1', 'Depends on the compiler'], 'A', 'easy'],
  ['Which function reads a whole line including spaces?', ['scanf("%s")', 'gets / fgets', 'getchar only', 'puts'], 'B', 'medium'],
  ['What is a pointer in C?', ['A variable that stores an address', 'A keyword for constants', 'A loop counter', 'A header file'], 'A', 'medium'],
  ['Which format specifier prints a string?', ['%d', '%c', '%s', '%f'], 'C', 'easy'],
  ['What does strlen return for "RCE"?', ['2', '3', '4', '0'], 'B', 'easy'],
  ['Which storage class keeps a local variable alive between calls?', ['auto', 'register', 'static', 'extern'], 'C', 'medium'],
  ['A structure in C groups which of the following?', ['Only integers', 'Variables of possibly different types', 'Only functions', 'Only pointers'], 'B', 'medium'],
  ['What is the result of 5 / 2 in integer C arithmetic?', ['2.5', '2', '3', '2.0'], 'B', 'easy'],
  ['Which header declares malloc and free?', ['stdio.h', 'stdlib.h', 'string.h', 'math.h'], 'B', 'medium'],
  ['What does the -> operator access?', ['An array element', 'A structure member through a pointer', 'A bit field only', 'A function argument'], 'B', 'hard'],
].map((row, i) =>
  makeMcq({
    id: `open-extra-mcq-${i + 1}`,
    topicSlug: 'technical-c-language',
    difficulty: row[3] as Question['difficulty'],
    question_text: row[0] as string,
    options: row[1] as [string, string, string, string],
    correctLetter: row[2] as 'A' | 'B' | 'C' | 'D',
    explanation: null,
  }),
);

function fourOptions(question: Question): boolean {
  return Array.isArray(question.options) && question.options.length === 4 && Boolean(question.correct_answer);
}

/** Same 30 MCQs for every student on this open-link exam, ordered from basic to advanced. */
export function buildOpenLinkMcqs(seed: string): Question[] {
  const pool = [...cLanguageMcqBank(), ...OPEN_LINK_EXTRA_MCQS].filter(fourOptions);
  const seen = new Set<string>();
  const unique = pool.filter((q) => {
    const key = q.question_text.trim().toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  void seed;
  unique.sort((a, b) => RANK[a.difficulty] - RANK[b.difficulty] || a.id.localeCompare(b.id));
  return unique.slice(0, OPEN_LINK_MCQ_COUNT).map((q, i) => ({
    ...q,
    id: `open-mcq-${i + 1}`,
  }));
}

export function openLinkCodingProblems(): ProgrammingProblem[] {
  return OPEN_LINK_CODING_PROBLEMS.slice(0, OPEN_LINK_CODING_COUNT);
}

export function openLinkProblemMarks(problem: ProgrammingProblem): number {
  if (typeof problem.marks === 'number' && problem.marks > 0) return problem.marks;
  if (problem.difficulty === 'Easy') return 10;
  if (problem.difficulty === 'Hard') return 20;
  return 15;
}
