import { parseTestCases } from '@/lib/dsa/grade';

/** Student-safe problem DTO — never includes reference solutions or hidden I/O. */
export type StudentCodingProblemDto = {
  id: string;
  slug: string;
  title: string;
  difficulty: string;
  category: string | null;
  tags: string[];
  statement: string;
  constraints: string | null;
  inputFormat: string;
  outputFormat: string;
  examples: Array<{ input: string; expectedOutput: string }>;
  sampleTests: Array<{ input: string; expectedOutput: string }>;
  studentExplanation: string | null;
  starterCode: Record<string, string>;
  languages: string[];
  hiddenTestCount: number;
  timeLimitMs: number | null;
  memoryLimitKb: number | null;
  position: number;
  points: number;
};

type ProblemRow = {
  id: string;
  slug: string;
  title: string;
  statement: string;
  constraints: string | null;
  inputFormat: string;
  outputFormat: string;
  difficulty: string;
  categoryLabel: string | null;
  tagsJson: unknown;
  studentExplanation: string | null;
  starterCodeJson: unknown;
  languagesJson: unknown;
  testCasesJson: unknown;
  timeLimitMs: number | null;
  memoryLimitKb: number | null;
  referenceSolutionsJson?: unknown;
  explanation?: string | null;
};

function asStringMap(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === 'string') out[k] = v;
  }
  return out;
}

function asStringArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.map(String);
}

/** Explicit whitelist serializer — never spreads the Prisma problem row. */
export function toStudentCodingProblemDto(
  problem: ProblemRow,
  meta: { position: number; points: number },
): StudentCodingProblemDto {
  const cases = parseTestCases(problem.testCasesJson);
  const publicCases = cases.filter((c) => !c.hidden);
  const hiddenTestCount = cases.filter((c) => c.hidden).length;
  const examples = publicCases.map((c) => ({
    input: c.input,
    expectedOutput: c.expectedOutput,
  }));

  return {
    id: problem.id,
    slug: problem.slug,
    title: problem.title,
    difficulty: problem.difficulty,
    category: problem.categoryLabel,
    tags: asStringArray(problem.tagsJson),
    statement: problem.statement,
    constraints: problem.constraints,
    inputFormat: problem.inputFormat,
    outputFormat: problem.outputFormat,
    examples,
    sampleTests: examples,
    studentExplanation: problem.studentExplanation,
    starterCode: asStringMap(problem.starterCodeJson),
    languages: asStringArray(problem.languagesJson).length
      ? asStringArray(problem.languagesJson)
      : ['java', 'python'],
    hiddenTestCount,
    timeLimitMs: problem.timeLimitMs,
    memoryLimitKb: problem.memoryLimitKb,
    position: meta.position,
    points: meta.points,
  };
}
