import { readFileSync, existsSync } from 'fs';
import path from 'path';
import { prisma } from '@/lib/prisma';
import { ensureDsaCurriculum } from '@/lib/dsa/ensure-curriculum';
import { ensureDsaSchemaExtensions } from '@/lib/dsa/ensure-tables';
import {
  validateQuestionBank,
  type ValidatedBankQuestion,
} from '@/lib/dsa/coding-bank/question-bank';
import { contestProblemStarter, slugForBankProblem } from '@/lib/dsa/coding-bank/starters';

const CODING_BANK_PREFIX = 'tree-network-bank';

export function resolveQuestionBankPath(explicit?: string): string {
  if (explicit && existsSync(explicit)) return explicit;
  const candidates = [
    path.join(process.cwd(), 'data', 'exam_portal_questions_with_solutions(2).json'),
    path.join(process.cwd(), 'data', 'exam_portal_questions_with_solutions(1).json'),
    path.join(process.cwd(), 'data', 'exam_portal_questions_with_solutions.json'),
    path.join(process.cwd(), 'exam_portal_questions_with_solutions(2).json'),
  ];
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  throw new Error(
    'Question bank JSON not found. Place exam_portal_questions_with_solutions(2).json under data/.',
  );
}

function topicSlugForCategory(category: string): string {
  return (
    'contest-' +
    category
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40)
  );
}

async function ensureTopic(category: string) {
  const slug = topicSlugForCategory(category);
  return prisma.dsaTopic.upsert({
    where: { slug },
    create: { slug, name: category, parentSlug: 'arena-contest' },
    update: { name: category },
  });
}

export async function upsertCodingBankProblem(q: ValidatedBankQuestion) {
  const topic = await ensureTopic(q.category);
  const sourceBankKey = `${CODING_BANK_PREFIX}:${q.sourceId}`;
  const slug = slugForBankProblem(q.sourceId, q.title);
  const testCasesJson = [
    {
      input: q.sampleInput,
      expectedOutput: q.sampleOutput,
      hidden: false,
      explanation: 'Sample from question bank',
    },
  ];
  const starterCodeJson = {
    java: contestProblemStarter('java'),
    python: contestProblemStarter('python'),
  };
  const referenceSolutionsJson = {
    ...(q.javaReference ? { java: q.javaReference } : {}),
    ...(q.pythonReference ? { python: q.pythonReference } : {}),
    _auditNotes: q.referenceAuditNotes,
  };

  return prisma.dsaProblem.upsert({
    where: { sourceBankKey },
    create: {
      slug,
      title: q.title,
      statement: q.statement,
      constraints: q.constraintsText,
      inputFormat: q.inputFormat,
      outputFormat: q.outputFormat,
      examplesJson: [{ input: q.sampleInput, expectedOutput: q.sampleOutput }],
      topicId: topic.id,
      conceptSlug: topic.slug,
      difficulty: q.difficulty,
      hintsJson: [],
      explanation: null,
      studentExplanation: q.studentExplanation,
      starterCodeJson,
      testCasesJson,
      languagesJson: ['java', 'python'],
      sourceBankKey,
      categoryLabel: q.category,
      tagsJson: q.tags,
      referenceSolutionsJson,
      referenceSolutionStatus: q.referenceSolutionStatus,
      timeLimitMs: 8000,
      memoryLimitKb: null,
      contestBank: true,
      isActive: true,
    },
    update: {
      title: q.title,
      statement: q.statement,
      constraints: q.constraintsText,
      inputFormat: q.inputFormat,
      outputFormat: q.outputFormat,
      examplesJson: [{ input: q.sampleInput, expectedOutput: q.sampleOutput }],
      topicId: topic.id,
      conceptSlug: topic.slug,
      difficulty: q.difficulty,
      studentExplanation: q.studentExplanation,
      starterCodeJson,
      testCasesJson,
      languagesJson: ['java', 'python'],
      categoryLabel: q.category,
      tagsJson: q.tags,
      referenceSolutionsJson,
      referenceSolutionStatus: q.referenceSolutionStatus,
      contestBank: true,
      isActive: true,
    },
  });
}

/** Import the 50-question coding bank used by the hard open-link exam. */
export async function importDsaCodingQuestionBank(options?: { filePath?: string }) {
  await ensureDsaCurriculum();
  await ensureDsaSchemaExtensions();
  const filePath = resolveQuestionBankPath(options?.filePath);
  const raw = JSON.parse(readFileSync(filePath, 'utf8')) as unknown;
  const validated = validateQuestionBank(raw);
  if (!validated.ok) {
    const msg = validated.issues
      .filter((i) => i.level === 'error')
      .map((i) => `${i.questionId ?? '-'}: ${i.message}`)
      .join('\n');
    throw new Error(`Question bank validation failed:\n${msg}`);
  }

  for (const q of validated.questions) {
    await upsertCodingBankProblem(q);
  }

  return {
    filePath,
    questionCountExpected: 50,
    imported: validated.questions.length,
    rejected: validated.issues.filter((i) => i.level === 'error').length,
    duplicates: validated.issues.filter((i) => /duplicate/i.test(i.message)).length,
    invalid: validated.issues.filter(
      (i) => i.level === 'error' && !/duplicate/i.test(i.message),
    ).length,
    issues: validated.issues,
  };
}
