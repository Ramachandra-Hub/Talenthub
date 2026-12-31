import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';

/** Marks a second attempt and holds the id of the attempt it replaces. */
export const OPEN_LINK_RETAKE_KEY = '__openLinkRetake';
/** Backup of the replaced attempt. No report reads it. */
export const OPEN_LINK_REPLACED_KEY = '__openLinkReplaced';

/** Open-link exams where students of the listed branches may write once more. */
const RETAKE_BRANCHES: Record<string, readonly string[]> = {
  // 31 December 2026
  'bf695947-eb7e-4294-9be1-780c86639a60': [
    'Computer Science Engineering',
    'Computer Science Engineering (Cyber Security)',
  ],
};

export function retakeBranchesForExam(examId: string | null | undefined): readonly string[] | null {
  return examId && Object.hasOwn(RETAKE_BRANCHES, examId) ? RETAKE_BRANCHES[examId]! : null;
}

export function branchMayRetake(examId: string | null | undefined, branch: string | null | undefined): boolean {
  return Boolean(branch && retakeBranchesForExam(examId)?.includes(branch.trim()));
}

const asObject = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

export function retakeOf(answers: unknown): string | null {
  const id = asObject(asObject(answers)[OPEN_LINK_RETAKE_KEY]).replaces;
  return typeof id === 'string' && id ? id : null;
}

/** Fields that must survive every rewrite of a second attempt's answers. */
export function keptRetakeFields(answers: unknown): Record<string, unknown> {
  const stored = asObject(answers);
  const out: Record<string, unknown> = {};
  for (const key of [OPEN_LINK_RETAKE_KEY, OPEN_LINK_REPLACED_KEY]) if (stored[key] != null) out[key] = stored[key];
  return out;
}

const num = (v: unknown) => (v == null ? null : Number(v));
/**
 * Turn the student's finished attempt into a fresh second attempt. The same row is reused under
 * the second attempt's id, so every report shows one result and a late request from the first
 * attempt can no longer reach it. The first result is kept inside as a backup.
 */
export async function beginRetakeAttempt(
  firstId: string,
  secondId: string,
  data: Prisma.TestAttemptUpdateManyMutationInput,
  answers: Record<string, unknown>,
  db: Pick<Prisma.TransactionClient, 'testAttempt'> = prisma,
): Promise<void> {
  const first = await db.testAttempt.findUnique({ where: { id: firstId } });
  if (!first?.completedAt) return;
  const backup = {
    id: first.id,
    replacedAt: new Date().toISOString(),
    testTitle: first.testTitle,
    status: first.status,
    scheduleId: first.scheduleId,
    startedAt: first.startedAt?.toISOString() ?? null,
    completedAt: first.completedAt.toISOString(),
    createdAt: first.createdAt.toISOString(),
    score: num(first.score),
    percentageScore: num(first.percentageScore),
    totalScore: num(first.totalScore),
    timeTaken: first.timeTaken ?? null,
    proctorFlags: first.proctorFlags ?? 0,
    proctorMetadata: first.proctorMetadata ?? null,
    answers: first.answers ?? null,
  };
  await db.testAttempt.updateMany({
    where: { id: firstId, completedAt: first.completedAt },
    data: {
      ...data,
      id: secondId,
      status: 'in_progress',
      completedAt: null,
      score: 0,
      percentageScore: 0,
      totalScore: null,
      timeTaken: 0,
      proctorFlags: 0,
      proctorMetadata: {},
      answers: JSON.parse(
        JSON.stringify({ ...answers, [OPEN_LINK_RETAKE_KEY]: { replaces: firstId }, [OPEN_LINK_REPLACED_KEY]: backup }),
      ) as Prisma.InputJsonValue,
    },
  });
}
