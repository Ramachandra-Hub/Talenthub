import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/server-auth';
import {
  findCompletedElevateXAttempt,
  normalizeRollNumber,
} from '@/lib/elevatex/completed-attempt';
import { fetchElevateXExamConfigForDepartment } from '@/lib/elevatex-admin';
import { getDbService } from '@/lib/db/get-db-service';
import { placementDepartmentIdFromBranch } from '@/lib/placement/student-candidate';
import { resolveStudentProfilePrisma } from '@/lib/db/test-attempts-prisma';
import { assignedElevateXWindow } from '@/lib/elevatex/assigned-window';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const access = await requireAuth(['student'], request);
    if ('response' in access) return access.response;
    const userId = access.ctx.user.id;
    const url = new URL(request.url);
    const scheduleId = url.searchParams.get('scheduleId') ?? '';
    const profile = await resolveStudentProfilePrisma(userId);
    const rollNumber = normalizeRollNumber(profile.roll_number ?? '');
    const requestedRoll = normalizeRollNumber(url.searchParams.get('rollNumber') ?? '');
    if (!rollNumber || (requestedRoll && requestedRoll !== rollNumber) ||
        !(await assignedElevateXWindow(scheduleId, rollNumber))) {
      return NextResponse.json({ completed: false, examWindowOpen: false }, {
        headers: { 'Cache-Control': 'private, no-store' },
      });
    }

    const departmentId = placementDepartmentIdFromBranch(profile.branch);

    const admin = getDbService();
    let examConfig:
      | Awaited<ReturnType<typeof fetchElevateXExamConfigForDepartment>>
      | undefined;
    if (admin) {
      examConfig = await fetchElevateXExamConfigForDepartment(admin, departmentId);
    }



    const prior = await findCompletedElevateXAttempt({
      userId,
      rollNumber: rollNumber || undefined,

    });

    const payload = {
      examWindowOpen: true,
      departmentId,
      technicalFormat: examConfig?.technicalFormat,
      enabledSections: examConfig?.enabledSections,
      examTotalMarks: examConfig?.examTotalMarks,
      examDurationSec: examConfig?.examDurationSec,
      programmingDefaultLanguage: examConfig?.programmingDefaultLanguage,
      programmingProblemCount: examConfig?.programmingProblems.length ?? 0,
      programmingProblems: examConfig?.enabledSections.includes('programming')
        ? examConfig?.programmingProblems ?? []
        : [],
    };

    if (!prior) {
      return NextResponse.json({
        completed: false,
        ...payload,
      });
    }

    return NextResponse.json({
      completed: true,
      attemptId: prior.id,
      score: prior.score,
      completedAt: prior.completed_at,
      ...payload,
    });
  } catch (err) {
    console.error('[elevatex/attempt-status]', err);
    return NextResponse.json(
      {
        completed: false,
        statusError: true,
        error: 'Could not verify ElevateX status. Try again in a moment.',
      },
      { status: 503 },
    );
  }
}
