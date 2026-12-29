import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/server-auth';
import { prisma } from '@/lib/prisma';
import { isUserAssignedToDsa } from '@/lib/dsa/roster';
import { COLLEGE } from '@/lib/college-brand';
import { studentErrorPayload } from '@/lib/safe-student-error';

export const runtime = 'nodejs';
export const maxDuration = 60;

export async function GET(request: Request) {
  const auth = await requireAuth(['student'], request);
  if ('response' in auth) return auth.response;

  try {
    const user = await prisma.user.findUnique({
      where: { id: auth.ctx.user.id },
      select: {
        fullName: true,
        rollNumber: true,
        branch: true,
        academicYear: true,
        email: true,
      },
    });

    let dsaAssigned = false;
    let dsaRoll = user?.rollNumber || '';
    try {
      const dsa = await isUserAssignedToDsa(auth.ctx.user.id);
      dsaAssigned = dsa.assigned;
      dsaRoll = dsa.rollNumber || dsaRoll;
    } catch (err) {
      console.error('[student/hub] optional DSA assignment unavailable:', err);
    }

    return NextResponse.json({
      college: COLLEGE.shortName,
      department: COLLEGE.departmentTitle,
      student: {
        name: user?.fullName?.trim() || 'Student',
        rollNumber: dsaRoll || user?.rollNumber || '',
        branch: user?.branch ?? null,
        year: user?.academicYear ?? null,
      },
      paths: {
        exams: {
          id: 'exams',
          title: 'Examinations',
          subtitle: 'Live slots, timed papers, results',
          href: '/exams',
          available: true,
        },
        dsa: {
          id: 'dsa',
          title: 'DSA Practice',
          subtitle: 'Day-wise coding track & weekly qualification',
          href: '/dsa-arena',
          available: dsaAssigned,
          unavailableReason: dsaAssigned
            ? null
            : 'DSA Arena is for IV Year (4th year) students. Sign in with 4th year selected, or ask faculty to assign your roll.',
        },
      },
    });
  } catch (err) {
    console.error('[student/hub]', err);
    return NextResponse.json(studentErrorPayload('Could not load student hub', err), { status: 500 });
  }
}
