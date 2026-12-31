import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/server-auth';
import { rateLimitInMemory } from '@/lib/rate-limit';
import { releaseStudentSessionPrisma } from '@/lib/student-session-lock-prisma';
import {
  resolveAssignedElevateX,
  saveElevateXProgress,
  startElevateXAttempt,
  submitElevateXAttempt,
} from '@/lib/elevatex/assigned-window';
import { NO_STORE, elevateXStatusPayload } from '@/lib/elevatex/attempt-payload';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const MAX_BODY_CHARS = 2_000_000;

/** Start, report progress on, or submit this student's ElevateX attempt. Every action is safe to retry. */
export async function POST(request: Request) {
  try {
    const access = await requireAuth(['student'], request);
    if ('response' in access) return access.response;
    const userId = access.ctx.user.id;

    const text = await request.text();
    if (text.length > MAX_BODY_CHARS) return NextResponse.json({ error: 'Submission is too large.' }, { status: 413 });
    let body: Record<string, unknown>;
    try {
      body = JSON.parse(text) as Record<string, unknown>;
      if (!body || typeof body !== 'object') throw new Error();
    } catch {
      return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
    }

    const action = body.action;
    if (action !== 'start' && action !== 'progress' && action !== 'submit') {
      return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
    }
    if (action === 'progress' && !rateLimitInMemory(`elevatex-progress:${userId}`, 12, 60_000).ok) {
      return NextResponse.json({ saved: false, throttled: true });
    }
    if (action !== 'progress') {
      const limit = rateLimitInMemory(`elevatex-${action}:${userId}`, 40, 60_000);
      if (!limit.ok) return NextResponse.json({ error: 'Too many requests. Retrying shortly.' }, { status: 429 });
    }

    // A second attempt starts only when the student asks for it.
    const exam = await resolveAssignedElevateX(userId, String(body.scheduleId ?? ''), {
      startRetake: action === 'start' && body.retake === true,
    });
    if (!exam) {
      return NextResponse.json(
        { completed: false, examWindowOpen: false, error: 'Your roll number is not on the roster for this examination.' },
        { status: 403 },
      );
    }
    if (action !== 'start' && exam.retake?.active && body.attemptId === exam.retake.firstId) {
      // A late retry from the first attempt must never touch the second.
      return NextResponse.json(
        action === 'progress' ? { saved: false, completed: true } : { ok: true, attemptId: exam.retake.firstId, alreadyCompleted: true },
        { headers: NO_STORE },
      );
    }
    if (action !== 'start' && body.attemptId !== exam.attemptId) {
      return NextResponse.json({ error: 'This attempt is no longer active. Reopen the exam from your examinations page.' }, { status: 409 });
    }

    if (action === 'start') {
      return NextResponse.json(elevateXStatusPayload(exam, await startElevateXAttempt(exam)), { headers: NO_STORE });
    }

    if (action === 'progress') {
      const attempt = await saveElevateXProgress(exam, body);
      return NextResponse.json({ saved: Boolean(attempt && !attempt.completed), completed: Boolean(attempt?.completed) });
    }

    const outcome = await submitElevateXAttempt(exam, body);
    if (!outcome.ok) return NextResponse.json({ error: outcome.error }, { status: outcome.status });
    void releaseStudentSessionPrisma(userId).catch(() => undefined);
    return NextResponse.json(outcome, { headers: NO_STORE });
  } catch (err) {
    console.error('[elevatex/attempt]', err);
    return NextResponse.json(
      { error: 'The server is busy. Your answers are kept on this device while we retry.', retryable: true },
      { status: 503 },
    );
  }
}
