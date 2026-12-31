import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/server-auth';
import { listOpenLinkReportExams, listOpenLinkReportRows } from '@/lib/admin/open-link-reports';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const headers = { 'Cache-Control': 'private, no-store' };

export async function GET(request: Request) {
  const auth = await requireAuth(['admin'], request);
  if ('response' in auth) return auth.response;
  try {
    const examId = new URL(request.url).searchParams.get('examId')?.trim();
    if (!examId) return NextResponse.json({ exams: await listOpenLinkReportExams() }, { headers });
    const rows = await listOpenLinkReportRows(examId);
    if (!rows) return NextResponse.json({ error: 'Open-link exam not found.' }, { status: 404 });
    return NextResponse.json({ rows }, { headers });
  } catch (err) {
    console.error('[open-link reports]', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Could not load open-link reports. Please try again.' }, { status: 500 });
  }
}
