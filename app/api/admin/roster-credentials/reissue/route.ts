import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/server-auth';
import { reissueRejectedRosterCredentials } from '@/lib/roster-credential-reissue';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const auth = await requireAuth(['admin']);
  if ('response' in auth) return auth.response;

  let facultyExamRequestId: string | undefined;
  try {
    const body = (await request.json().catch(() => ({}))) as { facultyExamRequestId?: string };
    facultyExamRequestId = body.facultyExamRequestId?.trim() || undefined;
  } catch {
    facultyExamRequestId = undefined;
  }

  try {
    const result = await reissueRejectedRosterCredentials({ facultyExamRequestId });
    if (!result.reissued) {
      return NextResponse.json({
        reissued: 0,
        message: 'No roster credentials needed reissue.',
      });
    }

    return new NextResponse(result.csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv;charset=utf-8',
        'Content-Disposition': 'attachment; filename="exam-roster-credentials-reissue.csv"',
        'X-Reissued-Count': String(result.reissued),
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[api/admin/roster-credentials/reissue]', message);
    return NextResponse.json({ error: 'Could not reissue roster credentials.' }, { status: 500 });
  }
}
