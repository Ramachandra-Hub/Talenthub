import type { Question } from '@/lib/types';
import type { ProgrammingProblem } from '@/lib/coding/sample-problems';
import type { CodingLanguageId } from '@/lib/coding/languages';
import { forkRng, shuffleInPlace } from '@/lib/competitive-exam/seed-rng';
import { makeMcq } from '@/lib/competitive-exam/question-factory';
import { openLinkProblemMarks } from '@/lib/placement/open-link-paper';

/** Shared rules for an open-link exam built from an uploaded question paper. Safe in the browser. */

export const MCQ_LETTERS = ['A', 'B', 'C', 'D'] as const;
export type McqLetter = (typeof MCQ_LETTERS)[number];

export const CUSTOM_PAPER_LANGUAGES = [
  { id: 'c', label: 'C' },
  { id: 'cpp', label: 'C++' },
  { id: 'java', label: 'Java' },
  { id: 'python', label: 'Python' },
] as const satisfies ReadonlyArray<{ id: CodingLanguageId; label: string }>;
export type CustomPaperLanguage = (typeof CUSTOM_PAPER_LANGUAGES)[number]['id'];

export const CUSTOM_PAPER_LIMITS = {
  maxMcqs: 200,
  maxPrograms: 20,
  maxTestCases: 10,
  minDurationMinutes: 5,
  // Attempts are closed by the server after three hours.
  maxDurationMinutes: 180,
  maxMarksPerQuestion: 100,
  maxUploadBytes: 5 * 1024 * 1024,
};

export type CustomCodingScoring = 'rubric' | 'tests';

export type DraftMcq = {
  question: string;
  options: string[];
  answer: McqLetter | '';
  /** Heading the question sat under in the uploaded file, used only for filtering. */
  group?: string;
};

export type DraftTestCase = { input: string; output: string };

export type DraftProgram = {
  title: string;
  statement: string;
  inputFormat: string;
  outputFormat: string;
  difficulty: ProgrammingProblem['difficulty'];
  marks: number;
  testCases: DraftTestCase[];
  group?: string;
};

export type DraftPaper = {
  mcqs: DraftMcq[];
  programs: DraftProgram[];
};

export type ParsedPaper = DraftPaper & { warnings: string[] };

/** Settings frozen with the paper. */
export type CustomPaperMeta = {
  mcqMarks: number;
  mcqCount: number;
  programCount: number;
  programMarks: number;
  languages: CustomPaperLanguage[];
  codingScoring: CustomCodingScoring;
  shuffle: boolean;
  instructions?: string;
};

export type CustomPaperInput = DraftPaper & {
  mcqMarks: number;
  languages: CustomPaperLanguage[];
  codingScoring: CustomCodingScoring;
  shuffle: boolean;
  instructions?: string;
};

export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

export function languageLabels(ids: readonly string[]): string {
  const labels = CUSTOM_PAPER_LANGUAGES.filter((l) => ids.includes(l.id)).map((l) => l.label as string);
  if (labels.length <= 1) return labels[0] ?? '';
  return `${labels.slice(0, -1).join(', ')} or ${labels[labels.length - 1]}`;
}

export function customPaperTotalMarks(meta: CustomPaperMeta): number {
  return meta.mcqCount * meta.mcqMarks + meta.programMarks;
}

export function customSectionName(kind: 'mcq' | 'coding', meta: Pick<CustomPaperMeta, 'mcqCount'>): string {
  if (kind === 'mcq') return 'Section A · Multiple-choice questions';
  return `Section ${meta.mcqCount > 0 ? 'B' : 'A'} · Programming`;
}

export function customMcqDescription(meta: CustomPaperMeta): string {
  return `${plural(meta.mcqCount, 'multiple-choice question')}. Each correct answer carries ${plural(meta.mcqMarks, 'mark')}. There is no negative marking.`;
}

export function customCodingDescription(meta: CustomPaperMeta): string {
  const scoring =
    meta.codingScoring === 'tests'
      ? 'Marks depend on how many test cases your program passes.'
      : 'Each program is evaluated on test cases, logic, complexity, edge cases, quality, stability, completion, and debugging.';
  return `${plural(meta.programCount, 'program')}. Use ${languageLabels(meta.languages)}. ${scoring}`;
}

/** One-line summary for exam cards. */
export function customPaperLabel(meta: CustomPaperMeta, durationSec: number): string {
  const parts: string[] = [];
  if (meta.mcqCount) parts.push(`${plural(meta.mcqCount, 'MCQ')} × ${plural(meta.mcqMarks, 'mark')}`);
  if (meta.programCount) parts.push(plural(meta.programCount, 'program'));
  parts.push(plural(customPaperTotalMarks(meta), 'mark'), `${Math.round(durationSec / 60)} min`);
  return parts.join(' · ');
}

/** Full description shown to students before they join. */
export function customPaperSummary(meta: CustomPaperMeta): string {
  const parts: string[] = [];
  if (meta.mcqCount) {
    parts.push(`Section A (${plural(meta.mcqCount * meta.mcqMarks, 'mark')}): ${customMcqDescription(meta)}`);
  }
  if (meta.programCount) {
    parts.push(`Section ${meta.mcqCount ? 'B' : 'A'} (${plural(meta.programMarks, 'mark')}): ${customCodingDescription(meta)}`);
  }
  parts.push(`Total: ${plural(customPaperTotalMarks(meta), 'mark')}.`);
  if (meta.instructions) parts.push(meta.instructions);
  return parts.join('\n');
}

function wholeNumber(value: unknown, min: number, max: number): number | null {
  const n = Number(value);
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
}

function cleanLanguages(value: unknown): CustomPaperLanguage[] {
  const list = Array.isArray(value) ? value.map(String) : [];
  return CUSTOM_PAPER_LANGUAGES.map((l) => l.id).filter((id) => list.includes(id));
}

/** Read stored settings. Counts and marks always come from the stored questions. */
export function readCustomPaperMeta(
  raw: unknown,
  mcqs: Question[],
  programs: ProgrammingProblem[],
): CustomPaperMeta | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Partial<CustomPaperMeta>;
  const languages = cleanLanguages(row.languages);
  return {
    mcqMarks: wholeNumber(row.mcqMarks, 1, CUSTOM_PAPER_LIMITS.maxMarksPerQuestion) ?? 1,
    mcqCount: mcqs.length,
    programCount: programs.length,
    programMarks: programs.reduce((sum, p) => sum + openLinkProblemMarks(p), 0),
    languages: languages.length ? languages : ['c', 'java', 'python'],
    codingScoring: row.codingScoring === 'tests' ? 'tests' : 'rubric',
    shuffle: row.shuffle === true,
    ...(typeof row.instructions === 'string' && row.instructions.trim()
      ? { instructions: row.instructions.trim() }
      : {}),
  };
}

const text = (value: unknown, max: number) =>
  (typeof value === 'string' || typeof value === 'number' ? String(value) : '')
    .replace(/\r\n?/g, '\n')
    .replace(/\u0000/g, '')
    .trim()
    .slice(0, max);

export function normalizeDifficulty(value: unknown): ProgrammingProblem['difficulty'] {
  const v = String(value ?? '').toLowerCase();
  if (/easy|simple|basic/.test(v)) return 'Easy';
  if (/hard|difficult|advanced/.test(v)) return 'Hard';
  return 'Medium';
}

export function defaultProgramMarks(difficulty: ProgrammingProblem['difficulty']): number {
  return difficulty === 'Easy' ? 5 : difficulty === 'Hard' ? 20 : 10;
}

/** Coerce untrusted input into the draft shape. */
export function cleanDraftPaper(raw: unknown): DraftPaper {
  const row = (raw && typeof raw === 'object' ? raw : {}) as { mcqs?: unknown; programs?: unknown };
  const obj = (v: unknown) => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});
  return {
    mcqs: (Array.isArray(row.mcqs) ? row.mcqs : []).map((item) => {
      const q = obj(item);
      const options = (Array.isArray(q.options) ? q.options : []).map((o) => text(o, 1000));
      while (options.length && !options[options.length - 1]) options.pop();
      const answer = text(q.answer, 1).toUpperCase();
      return {
        question: text(q.question, 4000),
        options,
        answer: (MCQ_LETTERS as readonly string[]).includes(answer) ? (answer as McqLetter) : '',
      };
    }),
    programs: (Array.isArray(row.programs) ? row.programs : []).map((item) => {
      const p = obj(item);
      return {
        title: text(p.title, 200),
        statement: text(p.statement, 10_000),
        inputFormat: text(p.inputFormat, 2000),
        outputFormat: text(p.outputFormat, 2000),
        difficulty: normalizeDifficulty(p.difficulty),
        marks: Number(p.marks),
        testCases: (Array.isArray(p.testCases) ? p.testCases : [])
          .map((t) => ({ input: text(obj(t).input, 20_000), output: text(obj(t).output, 20_000) }))
          .filter((t) => t.input || t.output),
      };
    }),
  };
}

export function mcqProblem(q: DraftMcq): string | null {
  if (!q.question.trim()) return 'Enter the question.';
  const options = q.options.map((o) => o.trim());
  while (options.length && !options[options.length - 1]) options.pop();
  if (options.length < 2) return 'Enter at least two options.';
  if (options.length > 4) return 'Use at most four options.';
  if (options.some((o) => !o)) return 'Fill every option in order, without gaps.';
  if (new Set(options).size !== options.length) return 'Two options are the same.';
  const idx = (MCQ_LETTERS as readonly string[]).indexOf(q.answer);
  if (idx < 0 || idx >= options.length) return 'Choose the correct answer.';
  return null;
}

export function programProblem(p: DraftProgram): string | null {
  if (!p.title.trim()) return 'Enter a title.';
  if (!p.statement.trim()) return 'Enter the problem statement.';
  if (wholeNumber(p.marks, 1, CUSTOM_PAPER_LIMITS.maxMarksPerQuestion) == null) {
    return `Marks must be a whole number from 1 to ${CUSTOM_PAPER_LIMITS.maxMarksPerQuestion}.`;
  }
  const cases = p.testCases.filter((t) => t.input.trim() || t.output.trim());
  if (!cases.length) return 'Add at least one test case so the program can be graded.';
  if (cases.length > CUSTOM_PAPER_LIMITS.maxTestCases) {
    return `Use at most ${CUSTOM_PAPER_LIMITS.maxTestCases} test cases.`;
  }
  if (cases.some((t) => !t.output.trim())) return 'Every test case needs an expected output.';
  return null;
}

export function validateSchedule(startsAt: Date, endsAt: Date, durationMinutes: number, now = Date.now()): string | null {
  if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) return 'Set the start and end time.';
  if (endsAt.getTime() <= startsAt.getTime()) return 'The end time must be after the start time.';
  if (endsAt.getTime() <= now) return 'The end time is in the past.';
  if (endsAt.getTime() - startsAt.getTime() < durationMinutes * 60_000) {
    return `The window between start and end must be at least ${durationMinutes} minutes, the exam duration.`;
  }
  return null;
}

export function validateDuration(value: unknown): number | null {
  return wholeNumber(value, CUSTOM_PAPER_LIMITS.minDurationMinutes, CUSTOM_PAPER_LIMITS.maxDurationMinutes);
}

export type BuiltCustomPaper = {
  mcqs: Question[];
  programs: ProgrammingProblem[];
  meta: CustomPaperMeta;
  totalMarks: number;
};

export function buildCustomPaper(input: CustomPaperInput): { paper: BuiltCustomPaper } | { error: string } {
  const draft = cleanDraftPaper(input);
  const { mcqs, programs } = draft;
  if (!mcqs.length && !programs.length) return { error: 'Add at least one question.' };
  if (mcqs.length > CUSTOM_PAPER_LIMITS.maxMcqs) return { error: `Use at most ${CUSTOM_PAPER_LIMITS.maxMcqs} MCQs.` };
  if (programs.length > CUSTOM_PAPER_LIMITS.maxPrograms) {
    return { error: `Use at most ${CUSTOM_PAPER_LIMITS.maxPrograms} programs.` };
  }
  const mcqMarks = mcqs.length ? wholeNumber(input.mcqMarks, 1, CUSTOM_PAPER_LIMITS.maxMarksPerQuestion) : 1;
  if (mcqMarks == null) {
    return { error: `Marks per MCQ must be a whole number from 1 to ${CUSTOM_PAPER_LIMITS.maxMarksPerQuestion}.` };
  }
  const languages = cleanLanguages(input.languages);
  if (programs.length && !languages.length) return { error: 'Choose at least one programming language.' };

  for (let i = 0; i < mcqs.length; i += 1) {
    const problem = mcqProblem(mcqs[i]!);
    if (problem) return { error: `MCQ ${i + 1}: ${problem}` };
  }
  for (let i = 0; i < programs.length; i += 1) {
    const problem = programProblem(programs[i]!);
    if (problem) return { error: `Program ${i + 1}: ${problem}` };
  }

  const questions = mcqs.map((q, i) => {
    const [a = '', b = '', c = '', d = ''] = q.options;
    return {
      ...makeMcq({
        id: `open-mcq-${i + 1}`,
        topicSlug: 'open-link',
        question_text: q.question,
        options: [a, b, c, d],
        correctLetter: q.answer as McqLetter,
      }),
      options: [...q.options],
    };
  });
  const built: ProgrammingProblem[] = programs.map((p, i) => ({
    id: `open-prog-${i + 1}`,
    title: p.title,
    difficulty: p.difficulty,
    marks: p.marks,
    statement: p.statement,
    inputFormat: p.inputFormat,
    outputFormat: p.outputFormat,
    sampleInput: p.testCases[0]!.input,
    sampleOutput: p.testCases[0]!.output,
    testCases: p.testCases.map((t) => ({ input: t.input, expectedOutput: t.output })),
  }));
  const meta = readCustomPaperMeta(
    { mcqMarks, languages, codingScoring: input.codingScoring, shuffle: input.shuffle, instructions: text(input.instructions, 1000) },
    questions,
    built,
  )!;
  return { paper: { mcqs: questions, programs: built, meta, totalMarks: customPaperTotalMarks(meta) } };
}

/** Turn a stored paper back into editable drafts, to reuse it for a new exam. */
export function draftFromStoredPaper(mcqs: Question[], programs: ProgrammingProblem[]): DraftPaper {
  return {
    mcqs: mcqs.map((q) => ({
      question: q.question_text,
      options: (q.options ?? []).map(String),
      answer: String(q.correct_answer ?? '').toUpperCase() as McqLetter,
    })),
    programs: programs.map((p) => ({
      title: p.title,
      statement: p.statement,
      inputFormat: p.inputFormat ?? '',
      outputFormat: p.outputFormat ?? '',
      difficulty: p.difficulty,
      marks: openLinkProblemMarks(p),
      testCases: p.testCases.map((t) => ({ input: t.input, output: t.expectedOutput })),
    })),
  };
}

/** The paper as one student sees it. Grading rebuilds the same order from the attempt id. */
export function customPaperForAttempt(
  mcqs: Question[],
  programs: ProgrammingProblem[],
  meta: CustomPaperMeta,
  seed: string,
): { mcqs: Question[]; programs: ProgrammingProblem[] } {
  if (!meta.shuffle) return { mcqs, programs };
  const rng = forkRng(seed, 'custom-open-paper');
  const shuffledMcqs = mcqs.map((q) => {
    const options = (q.options ?? []).map(String);
    // "All of the above" and similar options only make sense in their original place.
    if (options.some((o) => /\b(all|none|both|neither)\b.*\b(above|these|them)\b|\bboth\s*\(?[a-d]\)?\s*(and|&)/i.test(o))) return q;
    const order = options.map((_, i) => i);
    shuffleInPlace(order, rng);
    const shown = order.map((i) => options[i]!);
    const correct = order.indexOf((MCQ_LETTERS as readonly string[]).indexOf(q.correct_answer));
    return {
      ...q,
      options: shown,
      option_a: shown[0] ?? '',
      option_b: shown[1] ?? '',
      option_c: shown[2] ?? '',
      option_d: shown[3] ?? '',
      correct_answer: MCQ_LETTERS[correct] ?? q.correct_answer,
    };
  });
  shuffleInPlace(shuffledMcqs, rng);
  const shuffledPrograms = [...programs];
  shuffleInPlace(shuffledPrograms, rng);
  return { mcqs: shuffledMcqs, programs: shuffledPrograms };
}
