'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { signOutClient } from '@/lib/client-auth';
import { ElevateXScorecardView } from '@/components/placement/elevatex-scorecard-view';
import type { PlacementScorecard } from '@/lib/placement/types';

export default function PlacementResultPage() {
  const params = useParams<{ attemptId: string }>();
  const attemptId = String(params.attemptId ?? '');
  const [scorecard, setScorecard] = useState<PlacementScorecard | null>(null);
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const res = await fetch(`/api/student/elevatex/scorecard/${encodeURIComponent(attemptId)}`, {
        credentials: 'include',
        cache: 'no-store',
      });
      const json = (await res.json().catch(() => ({}))) as { scorecard?: PlacementScorecard };
      if (!cancelled && res.ok && json.scorecard) setScorecard(json.scorecard);
      if (!cancelled) setChecked(true);
      if (!res.ok) void signOutClient();
    })().catch(() => {
      if (!cancelled) setChecked(true);
      void signOutClient();
    });
    return () => {
      cancelled = true;
    };
  }, [attemptId]);

  if (scorecard) {
    return (
      <main className="mx-auto max-w-4xl px-4 py-8">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#1e3a5f]">Individual report</p>
        <h1 className="mt-2 text-2xl font-bold text-[#0c2340]">Your examination report</h1>
        <div className="mt-6">
          <ElevateXScorecardView scorecard={scorecard} />
        </div>
        <div className="mt-6">
          <Button type="button" onClick={() => void signOutClient().then(() => { window.location.href = '/auth/role'; })}>
            Finish and sign out
          </Button>
        </div>
      </main>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 px-4">
      <div className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#1e3a5f]">Exam submitted</p>
        <h1 className="mt-3 text-2xl font-bold text-[#0c2340]">Thank you.</h1>
        <p className="mt-2 text-slate-700">
          {checked
            ? 'Your response has been submitted successfully. You can now close this window.'
            : 'Preparing your confirmation…'}
        </p>
        <p className="mt-2 text-sm text-slate-500">
          Scores and scorecards are available only in the admin portal.
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <Button type="button" onClick={() => window.close()}>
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
