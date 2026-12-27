import { signIn } from '@/auth';
import { studentAuthEmail, validatePassword, validateRollNumber } from '@/lib/college-auth';
import { normalizeRoll } from '@/lib/exam-schedule-slots';
import { ensureSchemaForAuth } from '@/lib/db/ensure-schema-for-auth';
import { classifyDatabaseError } from '@/lib/db/rds-connectivity';
import { getAuthSetupErrors } from '@/lib/auth/config-check';
import { prisma } from '@/lib/prisma';
import { createStudentSessionId } from '@/lib/student-session-cookie';
import { hashPassword } from '@/lib/password';
import { COLLEGE } from '@/lib/college-brand';
import { isFourthYearForDsa } from '@/lib/dsa/roster';
import {
  ensureRosterStudentAccount,
  isSampleStudentPassword,
  isRollOnExamRoster,
} from '@/lib/auth/student-roster-gate';

export { copyAuthSessionCookiesToResponse } from '@/lib/auth/copy-auth-session-cookies';

export type StudentSignInInput = {
  rollNumber: string;
  password: string;
  department?: string;
  year?: string;
  /** Set after open-link join already authenticated the student. */
  openJoinProof?: string;
  /** Open-link exams: take over any stale device lock for this roll. */
  forceClaimSession?: boolean;
};

export type StudentSignInResult =
  | { error: string }
  | { userId: string; email: string; sessionId: string };

/**
 * IV Year (4th year) students may self-provision on first login with the sample password.
 * No exam roster upload is required for them.
 */
async function ensureIvYearStudentAccount(input: {
  rollNumber: string;
  password: string;
  department: string;
  year: string;
}): Promise<{ error?: string }> {
  const email = studentAuthEmail(input.rollNumber);
  const existing = await prisma.user.findFirst({
    where: {
      OR: [
        { rollNumber: input.rollNumber },
        { rollNumber: input.rollNumber.replace(/\s+/g, '') },
        { email },
      ],
    },
    include: { adminUser: true },
  });

  if (existing?.adminUser) {
    return { error: 'This account cannot sign in as a student.' };
  }

  const passErr = validatePassword(input.password);
  if (passErr) return { error: passErr };

  const usingSample = isSampleStudentPassword(input.password);
  const passwordHash = await hashPassword(input.password);

  if (existing) {
    // IV Year + sample password always unlocks the account (resets hash).
    // Also set hash when the account has no password yet.
    const mustResetPassword = usingSample || !existing.passwordHash;
    await prisma.user.update({
      where: { id: existing.id },
      data: {
        branch: input.department || existing.branch || undefined,
        academicYear: input.year || existing.academicYear || undefined,
        college: COLLEGE.shortName,
        userRole: 'student',
        ...(mustResetPassword ? { passwordHash } : {}),
      },
    });
    return {};
  }

  await prisma.user.create({
    data: {
      email,
      passwordHash,
      rollNumber: input.rollNumber.replace(/\s+/g, ''),
      fullName: input.rollNumber,
      branch: input.department || null,
      academicYear: input.year,
      college: COLLEGE.shortName,
      userRole: 'student',
      subscriptionStatus: 'free',
    },
  });

  return {};
}

export async function runStudentCredentialSignIn(
  input: StudentSignInInput,
): Promise<StudentSignInResult> {
  const setupErrors = getAuthSetupErrors();
  if (setupErrors.length) {
    return { error: `Login is not configured: ${setupErrors.join(' ')}` };
  }

  try {
    await ensureSchemaForAuth();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const { remediation } = classifyDatabaseError(message);
    return { error: remediation[0] ?? message };
  }

  const rollNumber = normalizeRoll(input.rollNumber);
  const password = input.password ?? '';
  const department = input.department?.trim() ?? '';
  const year = input.year?.trim() ?? '';
  const openJoinProof = input.openJoinProof?.trim() ?? '';

  if (!rollNumber) {
    return { error: 'Roll number is required.' };
  }
  if (!password && !openJoinProof) {
    return { error: 'Roll number and password are required.' };
  }

  const rollErr = validateRollNumber(rollNumber);
  if (rollErr) return { error: rollErr };

  const isIvYear = isFourthYearForDsa(year);

  if (!openJoinProof) {
    if (isIvYear) {
      // IV Year: sample password (Exam2026) or any valid password — self-provision allowed.
      try {
        const provisioned = await ensureIvYearStudentAccount({
          rollNumber,
          password,
          department,
          year,
        });
        if (provisioned.error) return { error: provisioned.error };
      } catch (err) {
        console.error('[student signin] IV Year provision failed:', err);
        const message = err instanceof Error ? err.message : String(err);
        if (!/unique|duplicate/i.test(message)) {
          const { remediation } = classifyDatabaseError(message);
          return { error: remediation[0] ?? 'Could not create student account.' };
        }
      }
    } else {
      // Non-IV: must be on exam roster. Sample password alone is not enough.
      if (isSampleStudentPassword(password)) {
        const onRoster = await isRollOnExamRoster(rollNumber);
        if (!onRoster) {
          return {
            error:
              'Sample password login is only for IV Year (4th year). Select IV Year, or ask faculty to add your roll to the exam roster.',
          };
        }
      }

      try {
        const rostered = await ensureRosterStudentAccount({
          rollNumber,
          password,
          department,
          year,
        });
        if (rostered.error) return { error: rostered.error };
      } catch (err) {
        console.error('[student signin] roster provision failed:', err);
        const message = err instanceof Error ? err.message : String(err);
        if (!/unique|duplicate/i.test(message)) {
          const { remediation } = classifyDatabaseError(message);
          return { error: remediation[0] ?? 'Could not verify exam roster.' };
        }
      }
    }
  }

  let result: Awaited<ReturnType<typeof signIn>>;
  try {
    result = await signIn('student', {
      rollNumber,
      password: password || 'open-join',
      openJoinProof: openJoinProof || undefined,
      year: year || undefined,
      redirect: false,
    });
  } catch (err) {
    console.error('[student signin] signIn failed:', err);
    const message = err instanceof Error ? err.message : String(err);
    const isCredentials =
      (err as { type?: string; code?: string } | null)?.type === 'CredentialsSignin' ||
      (err as { code?: string } | null)?.code === 'credentials' ||
      /credentialssignin/i.test(message);
    if (isCredentials) {
      if (openJoinProof) {
        return { error: 'Could not start the open-link exam session. Try joining again.' };
      }
      if (isIvYear) {
        return {
          error:
            'Invalid password. IV Year students may use the sample password Exam2026 on first login.',
        };
      }
      return {
        error:
          'Invalid roll number or password. Non–IV Year students must be on the exam roster.',
      };
    }
    if (message.includes('schema') || message.includes('Database tables')) {
      return { error: message };
    }
    return { error: 'Sign-in failed. Check server logs or database connectivity.' };
  }

  if (result?.error) {
    if (openJoinProof) {
      return { error: 'Could not start the open-link exam session. Try joining again.' };
    }
    if (isIvYear) {
      return {
        error:
          'Invalid password. IV Year students may use the sample password Exam2026 on first login.',
      };
    }
    return {
      error:
        'Invalid roll number or password. Non–IV Year students must be on the exam roster.',
    };
  }

  const email = studentAuthEmail(rollNumber);
  let user;
  try {
    user = await prisma.user.findFirst({
      where: {
        OR: [
          { rollNumber },
          { rollNumber: rollNumber.replace(/\s+/g, '') },
          { email },
        ],
      },
    });
  } catch (err) {
    console.error('[student signin] user lookup failed:', err);
    const message = err instanceof Error ? err.message : String(err);
    const { remediation } = classifyDatabaseError(message);
    return { error: remediation[0] ?? 'Database connection failed.' };
  }

  if (!user) {
    return {
      error: isIvYear
        ? 'Could not create your IV Year account. Try again with the sample password Exam2026.'
        : 'Account not found. Ask faculty to add your roll to the exam roster.',
    };
  }

  const sessionId = createStudentSessionId();
  const { forceClaimStudentSessionPrisma } = await import('@/lib/student-session-lock-prisma');
  const lock = await forceClaimStudentSessionPrisma(rollNumber, user.id, sessionId);
  if (!lock.lockActive) {
    return {
      error: 'Could not start your session. Wait a moment and try signing in again.',
    };
  }

  if (department || year) {
    await prisma.user.update({
      where: { id: user.id },
      data: {
        branch: department || undefined,
        academicYear: year || undefined,
        college: COLLEGE.shortName,
        userRole: 'student',
      },
    });
  }

  return { userId: user.id, email: user.email, sessionId };
}
