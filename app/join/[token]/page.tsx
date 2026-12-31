'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { AuthCard } from '@/components/auth/auth-card';
import { FormField, portalInputClass } from '@/components/auth/form-field';
import { COLLEGE, ACADEMIC_YEARS, DEPARTMENTS } from '@/lib/college-brand';
import { validatePassword, validateRollNumber } from '@/lib/college-auth';
import { StatusAlert } from '@/components/ui/status-alert';

export default function OpenExamJoinPage() {
  const params = useParams<{ token: string }>();
  const token = String(params.token ?? '');

  const [title, setTitle] = useState('Open exam');
  const [duration, setDuration] = useState<number | null>(null);
  const [kind, setKind] = useState<'exam' | 'dsa_hard_open' | 'elevatex'>('exam');
  const [guestJoin, setGuestJoin] = useState(true);
  const [cameraRequired, setCameraRequired] = useState(true);
  const [paperSummary, setPaperSummary] = useState<string | null>(null);
  const [retakeBranches, setRetakeBranches] = useState<string[]>([]);
  const [opensAt, setOpensAt] = useState<Date | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [rollNumber, setRollNumber] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [branch, setBranch] = useState<string>(DEPARTMENTS[0]);
  const [year, setYear] = useState<string>(ACADEMIC_YEARS[0]);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const res = await fetch(`/api/exams/open/${encodeURIComponent(token)}`, { cache: 'no-store' });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        title?: string;
        duration?: number;
        kind?: 'exam' | 'dsa_hard_open' | 'elevatex';
        guestJoin?: boolean;
        cameraRequired?: boolean;
        paperSummary?: string;
        startsAt?: string;
        retakeBranches?: string[];
      };
      if (cancelled) return;
      if (!res.ok) {
        setLoadError(json.error ?? 'This exam link is invalid or expired.');
        return;
      }
      setTitle(json.title ?? 'Open exam');
      setDuration(json.duration ?? null);
      setKind(json.kind === 'dsa_hard_open' ? 'dsa_hard_open' : json.kind === 'elevatex' ? 'elevatex' : 'exam');
      setGuestJoin(json.guestJoin !== false && json.kind !== 'dsa_hard_open');
      setCameraRequired(json.cameraRequired !== false);
      setPaperSummary(json.paperSummary ?? null);
      setRetakeBranches(json.retakeBranches ?? []);
      const start = json.startsAt ? new Date(json.startsAt) : null;
      setOpensAt(start && start.getTime() > Date.now() ? start : null);
    })().catch(() => {
      if (!cancelled) setLoadError('Could not load this exam link.');
    });
    return () => {
      cancelled = true;
    };
  }, [token]);

  useEffect(() => {
    if (!opensAt) return;
    const timer = window.setInterval(() => {
      if (opensAt.getTime() <= Date.now()) setOpensAt(null);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [opensAt]);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const errs: Record<string, string> = {};
    if (!guestJoin) {
      const rollErr = validateRollNumber(rollNumber);
      const passErr = validatePassword(password);
      if (rollErr) errs.rollNumber = rollErr;
      if (passErr) errs.password = passErr;
    } else {
      if (fullName.trim().length < 2) errs.fullName = 'Enter your full name.';
      const rollErr = validateRollNumber(rollNumber);
      if (rollErr) errs.rollNumber = rollErr;
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) errs.email = 'Enter a valid email address.';
    }
    setFieldErrors(errs);
    if (Object.keys(errs).length) return;

    setLoading(true);
    try {
      const res = await fetch(`/api/exams/open/${encodeURIComponent(token)}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(
          guestJoin
            ? { fullName: fullName.trim(), rollNumber: rollNumber.trim().toUpperCase(), email: email.trim(), branch, year }
            : { rollNumber: rollNumber.trim().toUpperCase(), password },
        ),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string; takeUrl?: string };
      if (!res.ok) throw new Error(json.error ?? 'Could not join the exam.');
      window.location.assign(json.takeUrl && json.takeUrl.startsWith('/') ? json.takeUrl : '/exams');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not join the exam.');
    } finally {
      setLoading(false);
    }
  };

  if (loadError) {
    return (
      <div className="portal-auth min-h-[calc(100dvh-4rem)] flex items-center justify-center px-4">
        <StatusAlert variant="error">{loadError}</StatusAlert>
      </div>
    );
  }

  return (
    <div className="portal-auth relative min-h-[calc(100dvh-4rem)] text-[#0c2340] px-4 py-10">
      <div className="relative z-10 mx-auto w-full max-w-lg">
        <AuthCard
          title={title}
          description={
            cameraRequired
              ? `${COLLEGE.rce} open exam link. Enter your name, roll number, branch, year, and email to start. Camera and microphone are required.`
              : `${COLLEGE.rce} open exam link for students without a camera. Enter your name, roll number, branch, year, and email. Start exam opens the paper directly.`
          }
        >
          <form onSubmit={onSubmit} className="space-y-5">
            {duration ? <p className="text-sm text-slate-600">Duration: {duration} minutes</p> : null}
            {!cameraRequired ? (
              <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950">
                This link is only for students who do not have a camera. After you press Start exam, the paper opens without asking for camera permission.
              </p>
            ) : null}
            {opensAt ? (
              <p role="status" className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-950">
                This exam opens on {opensAt.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}. You can start then.
              </p>
            ) : null}
            {guestJoin && paperSummary ? (
              <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700 whitespace-pre-line">
                {paperSummary}
              </p>
            ) : guestJoin ? (
              <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700">
                Section A: 25 multiple-choice questions, 2 marks each, no negative marking (50 marks, 30 min). Section B: eight programs — three Easy (5 marks), three Moderate (15 marks) and two Difficult (20 marks) (100 marks, 60 min). Use C, Java, or Python. Both sections are compulsory. The open-link report shows every question and the coding evaluation parameters.
              </p>
            ) : null}
            {retakeBranches.length ? (
              <p className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-950">
                {retakeBranches.join(' and ')} students can write this exam a second time. Use the same email and roll number. The second result replaces the first.
              </p>
            ) : null}
            {kind === 'dsa_hard_open' ? (
              <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                Hard coding exam · IV Year (4th year) only. Sign in with your roll number and examination password.
              </p>
            ) : null}
            {error ? <StatusAlert variant="error">{error}</StatusAlert> : null}

            {guestJoin ? (
              <>
                <FormField id="fullName" label="Full name" error={fieldErrors.fullName}>
                  <Input id="fullName" value={fullName} onChange={(e) => setFullName(e.target.value)} className={portalInputClass} required />
                </FormField>
                <FormField id="rollNumber" label="Roll number" error={fieldErrors.rollNumber}>
                  <Input id="rollNumber" value={rollNumber} onChange={(e) => setRollNumber(e.target.value)} className={portalInputClass} required />
                </FormField>
                <FormField id="email" label="Email" error={fieldErrors.email}>
                  <Input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={portalInputClass} required />
                </FormField>
                <FormField id="branch" label="Branch">
                  <select id="branch" value={branch} onChange={(e) => setBranch(e.target.value)} className={portalInputClass}>
                    {DEPARTMENTS.map((item) => (
                      <option key={item} value={item}>{item}</option>
                    ))}
                  </select>
                </FormField>
                <FormField id="year" label="Year">
                  <select id="year" value={year} onChange={(e) => setYear(e.target.value)} className={portalInputClass}>
                    {ACADEMIC_YEARS.map((item) => (
                      <option key={item} value={item}>{item}</option>
                    ))}
                  </select>
                </FormField>
              </>
            ) : (
              <>
                <FormField id="rollNumber" label="Roll number / registration number" error={fieldErrors.rollNumber}>
                  <Input id="rollNumber" value={rollNumber} onChange={(e) => setRollNumber(e.target.value)} className={portalInputClass} required />
                </FormField>
                <FormField id="password" label="Examination password" error={fieldErrors.password}>
                  <Input id="password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} className={portalInputClass} required />
                </FormField>
              </>
            )}

            <Button
              type="submit"
              disabled={loading || Boolean(opensAt)}
              className="w-full h-12 text-base font-semibold rounded-xl bg-gradient-to-r from-[#1e3a5f] to-[#16304f] text-white"
            >
              {loading ? 'Starting…' : opensAt ? 'Exam has not started' : 'Start exam →'}
            </Button>
          </form>
        </AuthCard>
      </div>
    </div>
  );
}
