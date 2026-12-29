import { NextRequest, NextResponse } from 'next/server';
import {
  copyAuthSessionCookiesToResponse,
  runStudentCredentialSignIn,
} from '@/lib/auth/student-sign-in-core';
import { guardLoginAttempt } from '@/lib/auth/login-rate-limit';
import { safeAuthHint } from '@/lib/auth/safe-auth-hint';
import { safeStudentError } from '@/lib/safe-student-error';

export async function POST(request: NextRequest) {
  const loginDenied = guardLoginAttempt(request, 'student');
  if (loginDenied) return loginDenied;
  let body: {
    rollNumber?: string;
    password?: string;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const idDenied = guardLoginAttempt(request, 'student', body.rollNumber);
  if (idDenied) return idDenied;

  try {
    const result = await runStudentCredentialSignIn({
      rollNumber: body.rollNumber ?? '',
      password: body.password ?? '',
    });

    if ('error' in result) {
      const status = result.error.includes('not configured') ||
        result.error.includes('Database') ||
        result.error.includes('schema')
        ? 503
        : 401;
      return NextResponse.json(
        {
          error: safeStudentError(
            'Sign in failed. Check your roll number and password.',
            result.error,
          ),
        },
        { status },
      );
    }

    const res = NextResponse.json({
      success: true,
      userId: result.userId,
      email: result.email,
    });
    return copyAuthSessionCookiesToResponse(res, result.sessionId);
  } catch (err) {
    console.error('[student signin]', err);
    const message = err instanceof Error ? err.message : 'Sign in failed';
    const status =
      message.includes('schema') || message.includes('Database') ? 503 : 500;
    return NextResponse.json(
      {
        error: safeStudentError(
          'Sign in failed. Check your roll number and password.',
          safeAuthHint(message, 'Sign in failed. Check your roll number and password.'),
        ),
      },
      { status },
    );
  }
}
