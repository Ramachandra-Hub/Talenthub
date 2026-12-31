import { prisma } from '@/lib/prisma';
import type { DbServiceClient } from '@/lib/db/get-db-service';
import { DEPARTMENTS } from '@/lib/college-brand';
import { publishProExam, type PublishProExamInput, type PublishProExamResult } from '@/lib/exams/publish-pro-exam';
import {
  OPEN_LINK_DURATION_MINUTES,
  OPEN_LINK_TOTAL_MARKS,
} from '@/lib/placement/open-link-paper';
import { normalizeOpenLinkWindow } from '@/lib/exams/open-link-window';

async function uniqueExamTitle(base: string): Promise<string> {
  const title = base.trim() || 'Open link examination';
  const existing = await prisma.exam.findUnique({ where: { title }, select: { id: true } });
  if (!existing) return title;
  return `${title} · ${Date.now().toString(36)}`;
}

/** Create the exams row and publish a guest open-link ElevateX paper. */
export async function publishBuilderOpenLinkExam(
  admin: DbServiceClient,
  input: {
    creatorUserId: string;
    title: string;
    description?: string | null;
    primaryDepartment?: string;
    startsAt: Date;
    endsAt: Date;
    /** Reserved exam id and tokens, so the paper and links are known before publishing. */
    reserved?: { examId: string; tokens: NonNullable<PublishProExamInput['openLinkTokens']> };
  },
): Promise<PublishProExamResult & { examId: string }> {
  const window = normalizeOpenLinkWindow(input.startsAt, input.endsAt);

  const exam = await prisma.exam.create({
    data: {
      ...(input.reserved ? { id: input.reserved.examId } : {}),
      title: await uniqueExamTitle(input.title),
      description: input.description?.trim() || 'Open-link technical assessment',
      duration: OPEN_LINK_DURATION_MINUTES,
      totalMarks: OPEN_LINK_TOTAL_MARKS,
      passingMarks: 0,
      startTime: window.startsAt,
      endTime: window.endsAt,
      status: 'draft',
      createdBy: input.creatorUserId,
    },
    select: { id: true },
  });

  const published = await publishProExam(admin, {
    examId: exam.id,
    creatorUserId: input.creatorUserId,
    primaryDepartment: input.primaryDepartment?.trim() || DEPARTMENTS[0] || 'Computer Science Engineering',
    targetYears: [],
    usesSlotScheduling: false,
    openLinkEnabled: true,
    openLinkTokens: input.reserved?.tokens,
  });

  return {
    ...published,
    examId: exam.id,
    warnings: window.warning ? [window.warning, ...published.warnings] : published.warnings,
  };
}
