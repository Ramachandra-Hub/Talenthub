'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { ProctorConsentGate } from '@/components/proctor/proctor-consent-gate';
import { createProctorSessionId } from '@/lib/exam-v2/proctoring';
import {
  currentElevateXScheduleId,
  fetchElevateXAttemptStatus,
  getElevateXTestId,
  sessionFromStatus,
  startElevateXAttempt,
  type ElevateXAttemptStatus,
} from '@/lib/placement/elevatex-attempt';
import {
  clearAttemptDraft,
  deriveGlobalTimeLeftSec,
  loadAttemptDraft,
  saveAttemptDraft,
  savePlacementProctorSessionId,
} from '@/lib/placement/session';

export default function PlacementAssessmentStartPage() {
  const router = useRouter();
  const [status, setStatus] = useState<ElevateXAttemptStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const launching = useRef(false);

  const takeUrl = () => `/placement/take?scheduleId=${encodeURIComponent(currentElevateXScheduleId())}`;

  /** Returns true when the status leaves the student free to continue. */
  const accept = useCallback(
    (next: ElevateXAttemptStatus) => {
      if (next.signedOut) {
        router.replace('/auth/login/student?redirect=/exams');
        return false;
      }
      if (next.statusError) {
        setLoadError('Could not verify your exam status. Check your internet connection and try again.');
        return false;
      }
      if (next.completed && next.attemptId) clearAttemptDraft(next.attemptId);
      setStatus(next);
      return true;
    },
    [router],
  );

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    launching.current = false;
    setStarting(false);
    const next = await fetchElevateXAttemptStatus();
    if (accept(next) && next.inProgress && next.attemptId) {
      const draft = loadAttemptDraft(next.attemptId);
      if (draft && (draft.pendingSubmit || next.proctor?.autoSubmitted || (next.elapsedSec ?? 0) >= (next.examDurationSec ?? Infinity))) {
        window.location.replace(takeUrl());
        return;
      }
    }
    if (!next.signedOut) setLoading(false);
  }, [accept]);

  useEffect(() => {
    void load();
  }, [load]);

  const beginExamAfterProctor = async () => {
    if (launching.current) return;
    launching.current = true;
    setStarting(true);
    const fail = (message: string | null) => {
      launching.current = false;
      setStarting(false);
      if (message) setLoadError(message);
    };
    const next = await startElevateXAttempt();
    if (!accept(next)) return fail(null);
    const session = sessionFromStatus(next);
    if (!session || !next.attemptId || !next.candidate) return fail(null);
    const proctorId =
      session.proctorSessionId || next.proctor?.sessionId || createProctorSessionId(getElevateXTestId(), next.candidate.userId);
    savePlacementProctorSessionId(proctorId);
    if (!saveAttemptDraft({ ...session, proctorSessionId: proctorId, globalTimeLeftSec: deriveGlobalTimeLeftSec(session) })) {
      return fail('Your answers cannot be saved in this browser. Allow site storage or leave private browsing, then try again.');
    }
    window.location.replace(takeUrl());
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <p className="text-slate-600">Loading your exam…</p>
      </div>
    );
  }

  if (loadError || !status) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 bg-slate-50 px-4">
        <p role="alert" className="text-slate-700 text-center max-w-md">
          {loadError ?? 'Could not load your exam. Please sign in again.'}
        </p>
        <div className="flex gap-3">
          <Button variant="outline" onClick={() => void load()}>
            Retry
          </Button>
          <Button asChild>
            <Link href="/exams">Back to examinations</Link>
          </Button>
        </div>
      </div>
    );
  }

  const who = status.candidate;
  return (
    <main className="max-w-lg mx-auto my-8 p-5">
      <h1 className="text-xl font-bold mb-1">{who?.examTitle || 'ElevateX'}</h1>
      {who ? (
        <p className="text-sm text-slate-600 mb-4">
          {who.fullName} · <span className="font-mono">{who.hallTicket}</span>
          {who.email ? ` · ${who.email}` : ''}
          {who.branch ? ` · ${who.branch}` : ''}
          {who.year ? ` · ${who.year}` : ''}
          {status.examDurationSec ? ` · ${Math.round(status.examDurationSec / 60)} minutes` : ''}
        </p>
      ) : null}
      {status.completed ? (
        <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-950">
          <p className="font-semibold">You have already submitted this exam.</p>
          <p className="mt-1">Each student gets one attempt.</p>
          {status.attemptId ? (
            <Link href={`/placement/result/${status.attemptId}`} className="mt-2 inline-block underline">
              View submission confirmation
            </Link>
          ) : null}
        </div>
      ) : status.examWindowOpen !== true ? (
        <p role="alert" className="mb-4">
          This exam is not open right now, or your roll number is not on its roster.
        </p>
      ) : starting ? (
        <p role="status">Opening your exam…</p>
      ) : (
        <>
          {status.inProgress ? (
            <p className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
              You have an attempt in progress and its timer is still running. Allow camera access to continue.
            </p>
          ) : null}
          <ProctorConsentGate startWhenReady onReady={beginExamAfterProctor} onCancel={() => router.replace('/exams')} />
        </>
      )}
      {!starting && <Link href="/exams" className="mt-4 inline-block underline">Back to examinations</Link>}
    </main>
  );
}
