import { NextResponse } from 'next/server';
import { performAppLogout } from '@/lib/auth/logout-server';
import { studentErrorPayload } from '@/lib/safe-student-error';

/** @deprecated Prefer POST /api/auth/logout — kept for older clients (moved from /api/auth/student/signout). */
export async function POST() {
  try {
    const result = await performAppLogout();
    return NextResponse.json({ success: true, ...result });
  } catch (err) {
    console.error('[auth/student/signout]', err);
    return NextResponse.json(studentErrorPayload('Logout failed', err), { status: 500 });
  }
}
