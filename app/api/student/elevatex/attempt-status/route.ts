import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/server-auth';
import { findElevateXAttempt, resolveAssignedElevateX } from '@/lib/elevatex/assigned-window';
import { NO_STORE, elevateXStatusPayload } from '@/lib/elevatex/attempt-payload';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const access = await requireAuth(['student'], request);
    if ('response' in access) return access.response;
    const scheduleId = new URL(request.url).searchParams.get('scheduleId') ?? '';
    const exam = await resolveAssignedElevateX(access.ctx.user.id, scheduleId);
    if (!exam) {
      return NextResponse.json({ completed: false, examWindowOpen: false, inProgress: false }, { headers: NO_STORE });
    }
    return NextResponse.json(elevateXStatusPayload(exam, await findElevateXAttempt(exam)), { headers: NO_STORE });
  } catch (err) {
    console.error('[elevatex/attempt-status]', err);
    return NextResponse.json(
      { completed: false, statusError: true, error: 'Could not verify your exam status. Try again in a moment.' },
      { status: 503 },
    );
  }
}
