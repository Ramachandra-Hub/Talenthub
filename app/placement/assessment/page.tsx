'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ElevateXLiveInfo } from '@/components/elevatex/elevatex-live-info';
import { ProctorConsentGate } from '@/components/proctor/proctor-consent-gate';
import { ELEVATEX_CHALLENGE_TITLE, ELEVATEX_REGISTRATION, ELEVATEX_TEST_COMPONENTS } from '@/lib/elevatex';
import { createProctorSessionId } from '@/lib/exam-v2/proctoring';
import { getElevateXTestId } from '@/lib/placement/elevatex-attempt';
import { COLLEGE } from '@/lib/college-brand';
import {
  PLACEMENT_TOTAL_SEC,
  defaultTechnicalFormatForDepartment,
} from '@/lib/placement/config';
import type { PlacementTechnicalFormat } from '@/lib/placement/types';
import { formatScorePercentLabel } from '@/lib/format-score';
import {
  buildElevateXCandidateFromStudent,
  studentElevateXProfileFromAuth,
  type StudentElevateXProfile,
} from '@/lib/placement/student-candidate';
import { getClientUser } from '@/lib/client-auth';
import { fetchElevateXAttemptStatus } from '@/lib/placement/elevatex-attempt';
import {
  buildPlacementSession,
  clearPlacementDrafts,
  getPlacementCompletedAttemptId,
  loadCandidateDraft, loadSession, loadPlacementProctorSessionId,
  saveCandidateDraft,
  savePlacementProctorSessionId,
  saveSession,
} from '@/lib/placement/session';

export default function PlacementAssessmentStartPage() {
  const router = useRouter();
  const [profile, setProfile] = useState<StudentElevateXProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const [priorAttempt, setPriorAttempt] = useState<{
    attemptId: string;
    score?: number;
    completedAt?: string | null;
  } | null>(null);
  const launching = useRef(false);
  const [authUserId, setAuthUserId] = useState<string | null>(null);
  const [technicalFormat, setTechnicalFormat] = useState<PlacementTechnicalFormat>('mcq');
  const [examDurationSec, setExamDurationSec] = useState(PLACEMENT_TOTAL_SEC);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [examWindowOpen, setExamWindowOpen] = useState<boolean | null>(null);

  const totalMinutes = Math.round(
    (examDurationSec > 0 ? examDurationSec : PLACEMENT_TOTAL_SEC) / 60,
  );

  const loadStudent = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const clientUser = await getClientUser();
      if (!clientUser?.id) {
        router.replace('/auth/login/student?redirect=/exams');
        return;
      }
      setAuthUserId(clientUser.id);

      let branch: string | null = null;
      let full_name: string | null = null;
      let college: string | null = null;

      const profileRes = await fetch('/api/student/profile', { credentials: 'include', signal: AbortSignal.timeout(15000) });
      if (!profileRes.ok) throw Error('Could not verify your student profile.');
      if (profileRes.ok) {
        const json = (await profileRes.json()) as {
          profile?: { full_name?: string | null; branch?: string | null; college?: string | null };
        };
        branch = json.profile?.branch ?? null;
        full_name = json.profile?.full_name ?? null;
        college = json.profile?.college ?? null;
      }

      const studentProfile = studentElevateXProfileFromAuth(
        clientUser.email ?? '',
        (clientUser.user_metadata ?? {}) as Record<string, unknown>,
        { full_name, branch, college },
      );
      if (!studentProfile.hallTicket.trim()) throw Error('Missing student roll number.');
      setProfile(studentProfile);

      const localCompletedId = getPlacementCompletedAttemptId(studentProfile.hallTicket);
      const status = await fetchElevateXAttemptStatus(studentProfile.hallTicket);
      setExamWindowOpen(status.examWindowOpen ?? false);
      if (status.statusError) {
        setLoadError(
          'Could not verify your ElevateX status. Check your internet connection and try again.',
        );
        return;
      }
      const fmt =
        status.technicalFormat ??
        defaultTechnicalFormatForDepartment(studentProfile.departmentId);
      setTechnicalFormat(fmt);
      if (status.examDurationSec) setExamDurationSec(status.examDurationSec);
      const completedAttemptId =
        status.completed && status.attemptId
          ? status.attemptId
          : localCompletedId;

      if (completedAttemptId) {
        setPriorAttempt({
          attemptId: completedAttemptId,
          score: status.score,
          completedAt: status.completedAt,
        });
        clearPlacementDrafts(studentProfile.hallTicket);
      }
    } catch (err) {
      console.error('[placement/assessment] loadStudent', err);
      setLoadError(
        err instanceof Error
          ? err.message
          : 'Could not load your ElevateX session. Please try again.',
      );
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    void loadStudent();
  }, [loadStudent]);

  const beginExamAfterProctor = async () => {
    if (!profile || !authUserId || priorAttempt || launching.current) return;
    launching.current = true;
    setStarting(true);
    try {
      const status = await fetchElevateXAttemptStatus(profile.hallTicket);
      if (status.statusError || status.examWindowOpen !== true || status.completed !== false)
        throw Error('Check your slot, submission status and network before retrying.');
      const scheduleId = new URLSearchParams(window.location.search).get('scheduleId');
      if (!scheduleId) throw Error('Reopen this exam from your assigned examinations.');
      const proctorId = createProctorSessionId(getElevateXTestId(), authUserId);
      const fmt =
        status.technicalFormat ??
        technicalFormat ??
        defaultTechnicalFormatForDepartment(profile.departmentId);
      const candidate = buildElevateXCandidateFromStudent(profile, {
        technicalFormat: fmt,
        enabledSections: status.enabledSections,
        examTotalMarks: status.examTotalMarks,
        examDurationSec: status.examDurationSec,
        programmingDefaultLanguage: status.programmingDefaultLanguage ?? 'c',
      });
      candidate.scheduleId = scheduleId;
      const session = buildPlacementSession(candidate, {
        enabledSections: status.enabledSections,
        examDurationSec: status.examDurationSec,
        programmingProblems: status.programmingProblems ?? [],
      });
      saveCandidateDraft(candidate);
      saveSession(session);
      savePlacementProctorSessionId(proctorId);
      if (loadSession()?.candidate.seed !== candidate.seed ||
          loadCandidateDraft()?.seed !== candidate.seed || loadPlacementProctorSessionId() !== proctorId)
        throw Error('Allow browser storage and try again.');
      window.location.replace('/placement/take?scheduleId=' + encodeURIComponent(scheduleId));
    } catch (err) {
      launching.current = false;
      setStarting(false);
      setLoadError(err instanceof Error ? err.message : 'Could not open the exam. Retry.');
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <p className="text-slate-600">Loading your ElevateX session…</p>
      </div>
    );
  }

  if (!profile || loadError) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 bg-slate-50 px-4">
        <p className="text-slate-700 text-center max-w-md">
          {loadError ?? 'Could not load your profile. Please sign in again.'}
        </p>
        <div className="flex gap-3">
          <Button variant="outline" onClick={() => void loadStudent()}>
            Retry
          </Button>
          <Button asChild>
            <Link href="/exams">Back to examinations</Link>
          </Button>
        </div>
      </div>
    );
  }

  if (!priorAttempt) {
    return <main className="max-w-lg mx-auto my-8 p-5">
      <h1 className="text-xl font-bold mb-4">ElevateX · {profile.hallTicket}</h1>
      {examWindowOpen !== true ? <p role="alert">This slot is closed or is not assigned to you.</p>
        : starting ? <p role="status">Opening your exam…</p>
        : <ProctorConsentGate startWhenReady onReady={beginExamAfterProctor} onCancel={() => router.replace('/exams')} />}
      {!starting && <Link href="/exams">Back to examinations</Link>}
    </main>;
  }

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-50 to-white">
      <div className="relative overflow-hidden bg-gradient-to-br from-fuchsia-500 via-purple-600 to-indigo-600 text-white">
        <div className="absolute -top-24 -right-20 h-72 w-72 rounded-full bg-pink-400/40 blur-3xl" aria-hidden />
        <div className="absolute -bottom-24 -left-10 h-72 w-72 rounded-full bg-cyan-300/30 blur-3xl" aria-hidden />
        <div className="relative max-w-5xl mx-auto px-4 py-8">
          <Link href="/exams" className="text-sm text-white/80 hover:text-white mb-4 inline-block">
            ← Back to examinations
          </Link>
          <div className="flex items-center gap-5">
            <div className="w-16 h-16 rounded-2xl bg-white/15 backdrop-blur ring-1 ring-white/30 flex items-center justify-center text-3xl shadow-lg shrink-0">
              🚀
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-white/85">
                {profile.collegeName ?? COLLEGE.shortName}
              </p>
              <h1 className="text-3xl sm:text-4xl font-black tracking-tight bg-gradient-to-r from-white via-fuchsia-100 to-cyan-200 bg-clip-text text-transparent">
                {ELEVATEX_CHALLENGE_TITLE}
              </h1>
              <p className="text-sm text-white/85 mt-1">
                Examination instructions · {ELEVATEX_REGISTRATION.mode} · {ELEVATEX_REGISTRATION.duration}
              </p>
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-5xl mx-auto px-4 py-10 grid md:grid-cols-5 gap-8">
        <Card className="md:col-span-3 p-6 sm:p-8 shadow-sm border-slate-200">
          <h2 className="text-xl font-bold text-slate-900 mb-1">Before you begin</h2>
          <p className="text-sm text-slate-600 mb-4">
            You are signed in — no need to re-enter your details. Read the instructions below, then start when
            you are ready.
          </p>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 mb-6 text-sm space-y-2">
            <p className="font-semibold text-slate-900">{profile.fullName}</p>
            <p className="text-slate-600">
              Roll: <span className="font-mono font-medium text-slate-800">{profile.hallTicket}</span>
            </p>
            <p className="text-slate-600">
              Branch: <span className="font-medium text-slate-800">{profile.departmentName}</span>
            </p>
            <p className="text-xs text-slate-500 leading-relaxed pt-1 border-t border-slate-200">
              Language for coding questions: <span className="font-medium text-slate-700">C only</span>
            </p>
          </div>

          <ElevateXLiveInfo className="mb-6" showExamInstructions />

          {priorAttempt ? (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 mb-6 text-sm text-emerald-950">
              <p className="font-semibold">You have already submitted ElevateX</p>
              <p className="mt-1 text-emerald-900/90">
                Roll <span className="font-mono font-medium">{profile.hallTicket}</span> has already
                been used for this examination. Each student may attempt ElevateX only once — you
                cannot start the exam again.
              </p>
              {priorAttempt.score != null ? (
                <p className="mt-2 font-medium">Your score: {formatScorePercentLabel(priorAttempt.score)}</p>
              ) : null}
              <div className="flex flex-wrap gap-2 mt-4">
                <Button asChild className="bg-emerald-800 hover:bg-emerald-900">
                  <Link href={`/placement/result/${priorAttempt.attemptId}`}>View your result</Link>
                </Button>
                <Button variant="outline" asChild>
                  <Link href="/exams">Back to examinations</Link>
                </Button>
              </div>
            </div>
          ) : null}
        </Card>

        <Card className="md:col-span-2 p-6 sm:p-8 shadow-sm border-slate-200 bg-slate-50">
          <h2 className="text-lg font-bold text-slate-900 mb-1">Your exam session</h2>
          <p className="text-xs text-slate-600 mb-4">
            Timer: <strong>{totalMinutes} minutes</strong> · Language: <strong>C</strong>
          </p>
          <h3 className="text-sm font-semibold text-slate-800 mb-2">Test components</h3>
          <ul className="space-y-3 text-sm">
            {ELEVATEX_TEST_COMPONENTS.map((component) => (
              <li
                key={component.name}
                className="flex items-center justify-between gap-3 rounded-md bg-white border border-slate-200 p-3"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-xl shrink-0" aria-hidden>
                    💻
                  </span>
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900">{component.name}</p>
                    <p className="text-xs text-slate-500">{component.questions}</p>
                  </div>
                </div>
              </li>
            ))}
          </ul>
          <p className="text-xs text-slate-500 mt-4">
            All coding questions must be solved in <strong>C</strong> using the in-browser compiler.
          </p>
        </Card>
      </div>
    </div>
  );
}
