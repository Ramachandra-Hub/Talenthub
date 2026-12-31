import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/server-auth';
import { prisma } from '@/lib/prisma';
import {
  listOpenLinkEntries,
  openLinkEntriesToXlsxBuffer,
  resolveOpenLinkPassword,
} from '@/lib/exams/open-exam-link';
import { parseElevateXScorecardFromAnswers } from '@/lib/placement/scorecard-payload';
import { enqueueOpenLinkGrading } from '@/lib/elevatex/open-link-grading-queue';

type Params = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, context: Params) {
  const auth = await requireAuth(['admin'], request);
  if ('response' in auth) return auth.response;

  const { id } = await context.params;
  const exam = await prisma.exam.findUnique({
    where: { id },
    select: { title: true, openLinkEnabled: true, openLinkToken: true, openLinkPassword: true, facultyExamRequestId: true },
  });
  // Results stay downloadable after the exam is ended.
  if (!exam || (!exam.openLinkEnabled && !exam.openLinkToken)) {
    return NextResponse.json({ error: 'Open link is not enabled for this exam.' }, { status: 404 });
  }

  const rows = await listOpenLinkEntries(id);
  const userIds = rows.map((row) => row.userId).filter((userId): userId is string => Boolean(userId));
  const users = await prisma.user.findMany({
    where: { id: { in: userIds } },
    select: { id: true, fullName: true, branch: true, academicYear: true },
  });
  const userById = new Map(users.map((user) => [user.id, user]));
  const schedule = exam.facultyExamRequestId
    ? await prisma.examSchedule.findFirst({
        where: { facultyExamRequestId: exam.facultyExamRequestId },
        orderBy: { createdAt: 'desc' },
        select: { id: true },
      })
    : null;
  const attempts = schedule && userIds.length
    ? await prisma.testAttempt.findMany({
        where: { scheduleId: schedule.id, userId: { in: userIds }, completedAt: { not: null } },
        select: { id: true, userId: true, answers: true, score: true, percentageScore: true, totalScore: true, completedAt: true },
      })
    : [];
  const attemptByUser = new Map(attempts.map((attempt) => [attempt.userId, attempt]));
  const buf = openLinkEntriesToXlsxBuffer(
    exam.title,
    resolveOpenLinkPassword(exam.openLinkPassword),
    rows.map((row) => {
      const user = row.userId ? userById.get(row.userId) : undefined;
      const attempt = row.userId ? attemptByUser.get(row.userId) : undefined;
      const scorecard = attempt ? parseElevateXScorecardFromAnswers(attempt.answers) : null;
      if (attempt && scorecard?.gradingPending) enqueueOpenLinkGrading(attempt.id);
      return {
        ...row,
        gradingPending: Boolean(scorecard?.gradingPending),
        fullName: row.fullName || scorecard?.candidate.fullName || user?.fullName || null,
        email: row.email || scorecard?.candidate.email || null,
        rollNumber: scorecard?.candidate.hallTicket || row.rollNumber,
        branch: row.branch || scorecard?.candidate.branch || user?.branch || '',
        year: row.year || scorecard?.candidate.year || user?.academicYear || '',
        earnedMarks: scorecard?.earnedMarks ?? null,
        totalMarks: scorecard?.totalMarks ?? null,
        percentage: scorecard?.percentage ?? (attempt?.percentageScore != null ? Number(attempt.percentageScore) : null),
        submittedAt: attempt?.completedAt ?? null,
      };
    }),
  );
  const filename = `${exam.title.replace(/[^a-z0-9]+/gi, '-').slice(0, 40) || 'exam'}-open-link.xlsx`;
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${filename}"`,
    },
  });
}
