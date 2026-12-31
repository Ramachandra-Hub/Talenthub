'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { currentElevateXScheduleId, fetchElevateXAttemptStatus } from '@/lib/placement/elevatex-attempt';

/** Student finish page. Marks and the individual report stay in the admin portal. */
export default function PlacementResultPage() {
  const [retakeUrl, setRetakeUrl] = useState<string | null>(null);

  useEffect(() => {
    const scheduleId = currentElevateXScheduleId();
    if (!scheduleId) return;
    let cancelled = false;
    void fetchElevateXAttemptStatus().then((status) => {
      if (!cancelled && status.completed && status.retake === 'available') {
        setRetakeUrl(`/placement/assessment?scheduleId=${encodeURIComponent(scheduleId)}`);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 px-4">
      <div className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#1e3a5f]">Exam submitted</p>
        <h1 className="mt-3 text-2xl font-bold text-[#0c2340]">Thank you.</h1>
        <p className="mt-2 text-slate-700">
          Your response has been submitted successfully. You can now close this window.
        </p>
        <p className="mt-2 text-sm text-slate-500">
          Scores and scorecards are available only in the admin portal.
        </p>
        {retakeUrl ? (
          <div className="mt-6 rounded-lg border border-slate-300 bg-slate-50 p-4 text-sm text-slate-700">
            <p className="font-semibold text-[#0c2340]">You can write this exam one more time.</p>
            <p className="mt-1">Your second result will replace this one. You can also come back later through the same link with the same email and roll number.</p>
            <Button asChild className="mt-3 bg-[#0c2340] text-white hover:bg-[#16304f]">
              <Link href={retakeUrl}>Go to second attempt</Link>
            </Button>
          </div>
        ) : null}
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <Button type="button" variant={retakeUrl ? 'outline' : 'default'} onClick={() => window.close()}>
            Close window
          </Button>
          <Button asChild variant="outline">
            <Link href="/auth/role">Exit to sign-in page</Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
