import { prisma } from '@/lib/prisma';
import type { DbServiceClient } from '@/lib/db/get-db-service';
import { DEPARTMENTS } from '@/lib/college-brand';
import { publishProExam, type PublishProExamResult } from '@/lib/exams/publish-pro-exam';
import {
  OPEN_LINK_DURATION_MINUTES,
  OPEN_LINK_TOTAL_MARKS,
} from '@/lib/placement/open-link-paper';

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
  },
): Promise<PublishProExamResult & { examId: string }> {
  if (!(input.startsAt.getTime() < input.endsAt.getTime())) {
    throw new Error('End date-time must be after start date-time.');
  }
  if (input.endsAt.getTime() - input.startsAt.getTime() < OPEN_LINK_DURATION_MINUTES * 60_000) {
    throw new Error('Open-link window must be at least 90 minutes.');
  }

  const exam = await prisma.exam.create({
    data: {
      title: await uniqueExamTitle(input.title),
      description: input.description?.trim() || 'Open-link technical assessment',
      duration: OPEN_LINK_DURATION_MINUTES,
      totalMarks: OPEN_LINK_TOTAL_MARKS,
      passingMarks: 0,
      startTime: input.startsAt,
      endTime: input.endsAt,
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
  });

  return { ...published, examId: exam.id };
}
