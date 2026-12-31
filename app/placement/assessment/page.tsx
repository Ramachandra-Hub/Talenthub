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
  const [retaking, setRetaking] = useState(false);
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
    const next = await startElevateXAttempt(retaking);
    if (!accept(next)) return fail(null);
    if (next.completed) setRetaking(false);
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
      {status.completed && !(retaking && status.retake === 'available') ? (
        <>
          <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-950">
            <p className="font-semibold">You have already submitted this exam.</p>
            <p className="mt-1">
              {status.retake === 'used'
                ? 'You have used both of your attempts.'
                : status.retake === 'available'
                  ? 'Your first attempt has been recorded.'
                  : status.retake === 'none'
                    ? 'A second attempt is available only to Computer Science Engineering and CSE (Cyber Security) students.'
                    : 'Each student gets one attempt.'}
            </p>
            {status.attemptId ? (
              <Link href={`/placement/result/${status.attemptId}`} className="mt-2 inline-block underline">
                View submission confirmation
              </Link>
            ) : null}
          </div>
          {status.retake === 'available' ? (
            <div className="mb-4 space-y-3 rounded-lg border border-slate-300 bg-white p-4 text-sm text-slate-700">
              <p className="font-semibold text-[#0c2340]">You can write this exam one more time</p>
              <p>
                Starting your second attempt removes your first result. Only your second result will count, even if it is lower. You get the same questions in a new order and the full time. This is your last attempt.
              </p>
              <Button type="button" className="bg-[#0c2340] text-white hover:bg-[#16304f]" onClick={() => setRetaking(true)}>
                Write second attempt
              </Button>
            </div>
          ) : null}
        </>
      ) : status.examWindowOpen !== true && !(retaking && status.retake === 'available') ? (
        <p role="alert" className="mb-4">
          This exam is not open right now, or your roll number is not on its roster.
        </p>
      ) : starting ? (
        <p role="status">Opening your exam…</p>
      ) : (
        <>
          {status.retake === 'used' || (retaking && status.retake === 'available') ? (
            <p className="mb-4 rounded-lg border border-slate-300 bg-slate-50 p-3 text-sm text-slate-800">
              <strong>Second attempt.</strong> Only this result will count.
              {status.completed ? (
                <button type="button" className="ml-2 underline" onClick={() => setRetaking(false)}>Cancel</button>
              ) : null}
            </p>
          ) : null}
          {status.inProgress ? (
            <p className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
              {status.cameraRequired === false
                ? 'You have an attempt in progress and its timer is still running. Continue the exam.'
                : 'You have an attempt in progress and its timer is still running. Allow camera access to continue.'}
            </p>
          ) : null}
          {status.cameraRequired === false ? (
            <div className="mb-6 rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3">
              <p className="text-sm font-semibold text-[#0c2340]">No camera required</p>
              <p className="text-xs text-slate-600 leading-relaxed">
                You joined with the no-camera link. Press Start exam to open the same paper. Tab switches are still recorded.
              </p>
              <Button type="button" onClick={() => void beginExamAfterProctor()}>
                Start exam
              </Button>
            </div>
          ) : (
            <ProctorConsentGate startWhenReady onReady={beginExamAfterProctor} onCancel={() => router.replace('/exams')} />
          )}
        </>
      )}
      {!starting && <Link href="/exams" className="mt-4 inline-block underline">Back to examinations</Link>}
    </main>
  );
}
