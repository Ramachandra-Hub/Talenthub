import { NextRequest, NextResponse } from 'next/server';
import { joinOpenExam } from '@/lib/exams/open-exam-link';
import {
  copyAuthSessionCookiesToResponse,
  runStudentCredentialSignIn,
} from '@/lib/auth/student-sign-in-core';
import { guardLoginAttempt } from '@/lib/auth/login-rate-limit';
import { openCodingLockCookieHeader } from '@/lib/exams/open-coding-lock';
import { createOpenJoinProof } from '@/lib/exams/open-join-proof';

type Params = { params: Promise<{ token: string }> };

export async function POST(request: NextRequest, context: Params) {
  const loginDenied = guardLoginAttempt(request, 'student');
  if (loginDenied) return loginDenied;

  const { token } = await context.params;
  let body: {
    rollNumber?: string;
    password?: string;
    fullName?: string;
    email?: string;
    branch?: string;
    year?: string;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const idDenied = guardLoginAttempt(request, 'student', body.rollNumber || body.email);
  if (idDenied) return idDenied;

  try {
    const joined = await joinOpenExam({
      token,
      rollNumber: body.rollNumber ?? '',
      password: body.password ?? '',
      fullName: body.fullName,
      email: body.email,
      branch: body.branch,
      year: body.year,
    });

    const openJoinProof = createOpenJoinProof(joined.userId);
    const signed = await runStudentCredentialSignIn({
      rollNumber: joined.rollNumber,
      password: body.password ?? '',
      openJoinProof,
      forceClaimSession: true,
    });
    if ('error' in signed) {
      return NextResponse.json(
        {
          error: signed.error,
          takeUrl: joined.takeUrl,
        },
        { status: 401 },
      );
    }

    const json = NextResponse.json({
      ok: true,
      takeUrl: joined.takeUrl,
      lockedOpenCoding: Boolean(joined.openCodingExamId),
    });
    const extraCookies = joined.openCodingExamId
      ? [openCodingLockCookieHeader(joined.openCodingExamId, joined.durationMinutes ?? 60)]
      : undefined;
    return copyAuthSessionCookiesToResponse(json, signed.sessionId, extraCookies);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Could not join exam';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
