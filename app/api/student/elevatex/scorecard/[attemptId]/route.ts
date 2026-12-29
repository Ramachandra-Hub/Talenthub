import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/server-auth';
import { attachElevateXScorecardToAttemptPrisma } from '@/lib/placement/elevatex-scorecard-recovery';
import { parseElevateXScorecardFromAnswers } from '@/lib/placement/scorecard-payload';
import { isUuidAttemptId } from '@/lib/db/resolve-test-id-for-insert';
import { isScopedElevateXAttemptId } from '@/lib/elevatex';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/** GET — the student who owns a completed open-link attempt may read their own report. */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ attemptId: string }> },
) {
  const auth = await requireAuth(['student'], request);
  if ('response' in auth) return auth.response;
  const { attemptId } = await params;
  if (!isUuidAttemptId(attemptId)) {
    return NextResponse.json({ error: 'Invalid attempt id' }, { status: 400 });
  }

  const attempt = await prisma.testAttempt.findFirst({
    where: { id: attemptId, userId: auth.ctx.user.id },
    select: { answers: true, scheduleId: true, completedAt: true, status: true },
  });
  if (!attempt?.scheduleId || (!attempt.completedAt && attempt.status !== 'completed')) {
    return NextResponse.json({ error: 'Report is not available yet.' }, { status: 404 });
  }

  const schedule = await prisma.examSchedule.findUnique({
    where: { id: attempt.scheduleId },
    select: { facultyExamRequestId: true },
  });
  const exam = schedule?.facultyExamRequestId
    ? await prisma.exam.findFirst({
        where: { facultyExamRequestId: schedule.facultyExamRequestId, openLinkEnabled: true },
        select: { id: true },
      })
    : null;
  if (!exam) return NextResponse.json({ error: 'Report is available in the admin portal.' }, { status: 403 });

  const scorecard = parseElevateXScorecardFromAnswers(attempt.answers);
  if (!scorecard) return NextResponse.json({ error: 'Report is not available yet.' }, { status: 404 });
  return NextResponse.json({ scorecard }, { headers: { 'Cache-Control': 'private, no-store' } });
}

/** POST — student saves ElevateX scorecard after submit (section-wise admin report). */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ attemptId: string }> },
) {
  const auth = await requireAuth(['student'], request);
  if ('response' in auth) return auth.response;

  const { attemptId } = await params;
  if (!isUuidAttemptId(attemptId)) {
    return NextResponse.json({ error: 'Invalid attempt id' }, { status: 400 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const answers =
    body.answers != null && typeof body.answers === 'object'
      ? (body.answers as Record<string, unknown>)
      : body.scorecard != null && typeof body.scorecard === 'object'
        ? ({
            _type: 'elevatex_scorecard_v1',
            scorecard: body.scorecard,
          } as Record<string, unknown>)
        : null;

  if (!answers || !parseElevateXScorecardFromAnswers(answers)) {
    return NextResponse.json({ error: 'scorecard or answers payload required' }, { status: 400 });
  }

  if (isScopedElevateXAttemptId(attemptId)) {
    return NextResponse.json({ error: 'Submitted answers cannot be changed.' }, { status: 409 });
  }

  const ok = await attachElevateXScorecardToAttemptPrisma(
    auth.ctx.user.id,
    attemptId,
    answers,
  );
  if (!ok) {
    return NextResponse.json({ error: 'Could not attach scorecard to attempt' }, { status: 404 });
  }

  return NextResponse.json({ ok: true, attemptId });
}
