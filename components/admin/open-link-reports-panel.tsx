'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { LoadingScreen } from '@/components/ui/loading-screen';
import { ElevateXScorecardReportModal } from '@/components/admin/elevatex-scorecard-report-modal';
import { useElevateXScorecardModal } from '@/hooks/use-elevatex-scorecard-modal';
import { downloadAllIndividualTestReportsZip } from '@/lib/admin/bulk-individual-test-reports';
import type { OpenLinkReportExam, OpenLinkReportRow, OpenLinkReportStatus } from '@/lib/admin/open-link-reports';
import { formatDateKeyLabel, getDateKeyInTimeZone } from '@/lib/admin/report-date-filter';
import { fetchWithAuth } from '@/lib/fetch-with-auth';
import { formatMarks, formatScorePercentLabel } from '@/lib/format-score';

const STATUS: Record<OpenLinkReportStatus, string> = {
  submitted: 'Submitted',
  'time-up': 'Auto-submitted (time up)',
  'auto-submitted': 'Auto-submitted (proctoring)',
  'closed-by-server': 'Closed after exam',
  writing: 'Writing now',
  'not-started': 'Joined, not started',
};

const selectClass = 'h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900';
const time = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true });
const dayKey = (iso: string) => getDateKeyInTimeZone(new Date(iso));
const cleanTitle = (title: string) => title.replace(/\s*·\s*[a-z0-9]{8}$/, '');
const marks = (earned: number | null, max: number | null) => (earned == null ? '—' : `${formatMarks(earned)} / ${formatMarks(max)}`);

function dayLabel(key: string) {
  const now = Date.now();
  const label = formatDateKeyLabel(key);
  if (key === getDateKeyInTimeZone(new Date(now))) return `Today · ${label}`;
  if (key === getDateKeyInTimeZone(new Date(now - 86_400_000))) return `Yesterday · ${label}`;
  return label;
}

async function getJson<T>(url: string): Promise<T> {
  const res = await fetchWithAuth(url, { cache: 'no-store' });
  const json = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(res.status === 401 ? 'Session expired. Sign in again at Admin Login.' : json.error || 'Could not load open-link reports.');
  return json;
}

export function OpenLinkReportsPanel() {
  const [exams, setExams] = useState<OpenLinkReportExam[] | null>(null);
  const [day, setDay] = useState('all');
  const [examId, setExamId] = useState('');
  const [rows, setRows] = useState<OpenLinkReportRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [link, setLink] = useState<'all' | 'camera' | 'no-camera'>('all');
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const modal = useElevateXScorecardModal();
  const current = useRef('');

  const loadExams = useCallback(async () => {
    try {
      setError(null);
      const { exams: list } = await getJson<{ exams: OpenLinkReportExam[] }>('/api/admin/test-reports/open-link');
      setExams(list);
      const wanted = new URLSearchParams(window.location.search).get('exam');
      setExamId((prev) => prev || (list.find((e) => e.id === wanted) ?? list.find((e) => e.state === 'live' && e.joined > 0) ?? list.find((e) => e.submitted > 0) ?? list[0])?.id || '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load open-link reports.');
    }
  }, []);

  const loadRows = useCallback(async (id: string, quiet = false) => {
    if (!id) return;
    if (!quiet) {
      setRows(null);
      setError(null);
    }
    try {
      const data = await getJson<{ rows: OpenLinkReportRow[] }>(`/api/admin/test-reports/open-link?examId=${encodeURIComponent(id)}`);
      if (current.current === id) setRows(data.rows);
    } catch (err) {
      if (current.current === id && !quiet) setError(err instanceof Error ? err.message : 'Could not load open-link reports.');
    }
  }, []);

  useEffect(() => {
    void loadExams();
  }, [loadExams]);

  useEffect(() => {
    current.current = examId;
    setNotice(null);
    if (!examId) return;
    void loadRows(examId);
  }, [examId, loadRows]);

  const exam = exams?.find((e) => e.id === examId);
  const pending = rows?.filter((r) => r.gradingPending).length ?? 0;
  const live = exam?.state === 'live' || pending > 0;
  useEffect(() => {
    if (!live || !examId) return;
    const t = window.setInterval(() => {
      if (!document.hidden) void loadRows(examId, true);
    }, 30_000);
    return () => window.clearInterval(t);
  }, [live, examId, loadRows]);

  const days = useMemo(() => [...new Set((exams ?? []).map((e) => dayKey(e.startsAt)))], [exams]);
  const shownDays = day === 'all' ? days : days.filter((d) => d === day);
  const group = useMemo(
    () => (rows ?? []).filter((r) => link === 'all' || r.cameraRequired === (link === 'camera')),
    [rows, link],
  );
  const done = useMemo(() => group.filter((r) => r.submittedAt), [group]);
  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return group.filter((r) => {
      if (filter === 'done' && !r.submittedAt) return false;
      if (filter === 'auto' && !['time-up', 'auto-submitted', 'closed-by-server'].includes(r.status)) return false;
      if ((filter === 'writing' || filter === 'not-started') && r.status !== filter) return false;
      return !q || [r.fullName, r.rollNumber, r.email, r.branch].some((v) => v.toLowerCase().includes(q));
    });
  }, [group, search, filter]);
  const exportable = visible.filter((r) => r.submittedAt && r.attemptId);

  const pickDay = (next: string) => {
    setDay(next);
    if (next !== 'all' && (!exam || dayKey(exam.startsAt) !== next)) {
      setExamId(exams?.find((e) => dayKey(e.startsAt) === next)?.id ?? '');
    }
  };
  const fileBase = (exam ? `open-link-${dayKey(exam.startsAt)}-${time(exam.startsAt).replace(/[^a-z0-9]+/gi, '')}` : 'open-link') + (link === 'all' ? '' : link === 'camera' ? '-with-camera' : '-without-camera');

  const downloadExcel = async () => {
    const XLSX = await import('xlsx');
    const toSheet = (list: OpenLinkReportRow[]) => list.map((r, i) => ({
      '#': i + 1,
      Name: r.fullName,
      'Roll number': r.rollNumber,
      Email: r.email,
      Branch: r.branch,
      Year: r.year,
      Link: r.cameraRequired == null ? '' : r.cameraRequired ? 'With camera' : 'Without camera',
      Attempt: r.attemptNumber ?? 1,
      Status: r.gradingPending ? `${STATUS[r.status]} (grading)` : STATUS[r.status],
      'MCQ marks': r.mcqMarks ?? '',
      'Coding marks': r.codingMarks ?? '',
      'Programs attempted': r.programsAttempted ?? '',
      'Total marks': r.earnedMarks ?? '',
      'Out of': r.totalMarks ?? '',
      Percentage: r.percentage ?? '',
      'Submitted at (IST)': r.submittedAt ? new Date(r.submittedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : '',
    }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(toSheet(visible)), 'Open link results');
    if (link === 'all' && visible.some((r) => r.cameraRequired === false)) {
      for (const [name, cam] of [['With camera', true], ['Without camera', false]] as const) {
        const part = visible.filter((r) => r.cameraRequired === cam);
        if (part.length) XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(toSheet(part)), name);
      }
    }
    XLSX.writeFile(wb, `${fileBase}.xlsx`);
  };

  const downloadZip = async (format: 'pdf' | 'csv') => {
    setBusy('Preparing…');
    setNotice(null);
    try {
      const result = await downloadAllIndividualTestReportsZip({
        format,
        zipBaseName: fileBase,
        rows: exportable.map((r) => ({
          attempt_id: r.attemptId!,
          user_id: r.userId ?? '',
          student_name: r.fullName,
          email: r.email,
          roll_number: r.rollNumber,
          branch: r.branch,
          academic_year: r.year,
          test_id: null,
          test_name: exam?.title ?? 'Open link examination',
          exam_type: 'elevatex',
          score: r.percentage ?? 0,
          status: 'completed',
          completed_at: r.submittedAt,
          created_at: r.startedAt ?? r.submittedAt!,
          time_taken_sec: null,
        })),
        onProgress: (n, total) => setBusy(`Preparing ${n} of ${total}…`),
      });
      setNotice(`${result.filesAdded} reports downloaded${result.skipped ? `, ${result.skipped} skipped` : ''}.`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Could not prepare the reports.');
    } finally {
      setBusy(null);
    }
  };

  if (error && !exams) {
    return (
      <Card className="p-8 text-center text-slate-700">
        <p>{error}</p>
        <Button variant="outline" className="mt-4" onClick={() => void loadExams()}>Try again</Button>
      </Card>
    );
  }
  if (!exams) return <LoadingScreen message="Loading open-link exams…" className="min-h-[30vh]" />;
  if (!exams.length) return <Card className="p-8 text-center text-slate-600">No open-link exams have been published yet.</Card>;

  const scores = done.map((r) => r.percentage ?? 0);
  const stats: Array<[string, string | number]> = [
    ['Joined', group.length],
    ['Reports ready', done.length],
    ['Writing now', group.filter((r) => r.status === 'writing').length],
    ['Average', scores.length ? formatScorePercentLabel(scores.reduce((a, b) => a + b, 0) / scores.length) : '—'],
    ['Highest', scores.length ? formatScorePercentLabel(Math.max(...scores)) : '—'],
  ];

  return (
    <div className="space-y-5">
      <Card className="border-[#c4a052]/30 bg-[#f8f4eb]/50 p-4">
        <p className="text-sm font-semibold text-[#0c2340]">Open link test reports</p>
        <p className="mb-3 mt-1 text-xs text-slate-600">
          Choose a date and an exam. Each report shows every question, the correct answer, and what the student answered or coded.
        </p>
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto] sm:items-end">
          <label className="text-xs font-semibold text-slate-700">
            Date
            <select className={`${selectClass} mt-1`} value={day} onChange={(e) => pickDay(e.target.value)}>
              <option value="all">All dates</option>
              {days.map((d) => <option key={d} value={d}>{dayLabel(d)}</option>)}
            </select>
          </label>
          <label className="text-xs font-semibold text-slate-700">
            Open link exam
            <select className={`${selectClass} mt-1`} value={examId} onChange={(e) => setExamId(e.target.value)}>
              {shownDays.map((d) => (
                <optgroup key={d} label={dayLabel(d)}>
                  {exams.filter((e) => dayKey(e.startsAt) === d).map((e) => (
                    <option key={e.id} value={e.id}>
                      {dayLabel(d).split(' · ')[0]} {time(e.startsAt)} · {cleanTitle(e.title)} · {e.submitted} report{e.submitted === 1 ? '' : 's'}{e.state === 'live' ? ' · Live' : ''}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          <Button variant="outline" onClick={() => { void loadExams(); void loadRows(examId); }}>Refresh</Button>
        </div>
        {exam ? (
          <p className="mt-3 text-xs text-slate-600">
            {formatDateKeyLabel(dayKey(exam.startsAt))}, {time(exam.startsAt)} – {time(exam.endsAt)} IST · {exam.mcqCount} MCQs · {exam.programCount} programs · {exam.state === 'live' ? 'Live now' : exam.state === 'scheduled' ? 'Scheduled' : 'Ended'}
          </p>
        ) : null}
      </Card>

      {error ? (
        <Card className="p-8 text-center text-slate-700">
          <p>{error}</p>
          <Button variant="outline" className="mt-4" onClick={() => void loadRows(examId)}>Try again</Button>
        </Card>
      ) : !rows ? (
        <LoadingScreen message="Loading student reports…" className="min-h-[30vh]" />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {stats.map(([label, value]) => (
              <Card key={label} className="border-slate-200 p-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
                <p className="mt-1 text-xl font-bold text-[#0c2340]">{value}</p>
              </Card>
            ))}
          </div>
          <div role="group" aria-label="Filter by link" className="grid gap-2 sm:grid-cols-3">
            {([
              ['all', 'Both links', rows],
              ['camera', 'With camera', rows.filter((r) => r.cameraRequired === true)],
              ['no-camera', 'Without camera', rows.filter((r) => r.cameraRequired === false)],
            ] as const).map(([key, label, list]) => (
              <button
                key={key}
                type="button"
                aria-pressed={link === key}
                onClick={() => setLink(key)}
                className={`flex items-center justify-between gap-3 rounded-md border px-4 py-3 text-left transition-colors ${link === key ? 'border-[#0c2340] bg-[#0c2340] text-white' : 'border-slate-300 bg-white text-[#0c2340] hover:border-[#0c2340]'}`}
              >
                <span>
                  <span className="block text-sm font-semibold">{label}</span>
                  <span className={`block text-xs ${link === key ? 'text-slate-300' : 'text-slate-500'}`}>
                    {list.filter((r) => r.submittedAt).length} submitted · {list.filter((r) => r.status === 'writing').length} writing
                  </span>
                </span>
                <span className="text-2xl font-bold tabular-nums">{list.length}</span>
              </button>
            ))}
          </div>
          {pending ? (
            <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950">
              Programs for {pending} student{pending === 1 ? '' : 's'} are still being graded. This list updates automatically.
            </p>
          ) : null}
          <Card className="border-slate-200 p-4">
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <Input aria-label="Search students" placeholder="Search name, roll number, branch" value={search} onChange={(e) => setSearch(e.target.value)} className="sm:max-w-xs" />
              <select aria-label="Filter by status" className={`${selectClass} sm:w-52`} value={filter} onChange={(e) => setFilter(e.target.value)}>
                <option value="all">All students</option>
                <option value="done">Reports ready</option>
                <option value="auto">Auto-submitted or closed</option>
                <option value="writing">Writing now</option>
                <option value="not-started">Not started</option>
              </select>
              <div className="flex flex-wrap gap-2 lg:ml-auto">
                <Button className="bg-emerald-600 text-white hover:bg-emerald-700" disabled={!visible.length} onClick={() => void downloadExcel()}>Excel</Button>
                <Button variant="outline" disabled={!exportable.length || Boolean(busy)} onClick={() => void downloadZip('pdf')}>All reports PDF</Button>
                <Button variant="outline" disabled={!exportable.length || Boolean(busy)} onClick={() => void downloadZip('csv')}>All reports CSV</Button>
              </div>
            </div>
            {busy || notice ? <p role="status" className="mb-3 text-sm text-slate-700">{busy ?? notice}</p> : null}
            {!visible.length ? (
              <p className="py-8 text-center text-sm text-slate-600">{!rows.length ? 'No students have joined this exam yet.' : !group.length ? `No students have joined with the ${link === 'camera' ? 'camera' : 'no-camera'} link.` : 'No students match this search.'}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[900px] text-left text-sm">
                  <thead className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
                    <tr>
                      {['#', 'Student', 'Branch', 'Link', 'Status', 'MCQ', 'Coding', 'Total', '%', 'Report'].map((h) => (
                        <th key={h} className="px-2 py-2 font-semibold">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {visible.map((r, i) => (
                      <tr key={r.id} className="border-b border-slate-100 align-top">
                        <td className="px-2 py-2 text-slate-500">{i + 1}</td>
                        <td className="px-2 py-2">
                          <p className="font-semibold text-slate-900">{r.fullName}</p>
                          <p className="font-mono text-xs text-slate-600">{r.rollNumber}</p>
                        </td>
                        <td className="px-2 py-2 text-slate-700">
                          {r.branch}
                          <p className="text-xs text-slate-500">{r.year}</p>
                        </td>
                        <td className="whitespace-nowrap px-2 py-2 text-slate-700">{r.cameraRequired == null ? '—' : r.cameraRequired ? 'With camera' : 'Without camera'}</td>
                        <td className="px-2 py-2 text-slate-700">
                          {STATUS[r.status]}
                          {r.submittedAt ? <p className="text-xs text-slate-500">{time(r.submittedAt)}</p> : null}
                          {r.attemptNumber === 2 ? <p className="text-xs font-semibold text-[#0c2340]">2nd attempt</p> : null}
                        </td>
                        <td className="whitespace-nowrap px-2 py-2 tabular-nums">{marks(r.mcqMarks, r.mcqMax)}</td>
                        <td className="whitespace-nowrap px-2 py-2 tabular-nums">
                          {r.gradingPending ? 'Grading…' : marks(r.codingMarks, r.codingMax)}
                          {r.programsAttempted != null ? <p className="text-xs text-slate-500">{r.programsAttempted} attempted</p> : null}
                        </td>
                        <td className="whitespace-nowrap px-2 py-2 font-semibold tabular-nums">{marks(r.earnedMarks, r.totalMarks)}</td>
                        <td className="whitespace-nowrap px-2 py-2 tabular-nums">{r.percentage == null ? '—' : formatScorePercentLabel(r.percentage)}</td>
                        <td className="px-2 py-2">
                          {r.submittedAt && r.attemptId ? (
                            <Button size="sm" className="bg-[#0c2340] text-white hover:bg-[#16304f]" onClick={() => void modal.open({ attemptId: r.attemptId!, studentName: r.fullName, rollNumber: r.rollNumber })}>
                              Full report
                            </Button>
                          ) : <span className="text-slate-400">—</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}

      <ElevateXScorecardReportModal
        open={modal.isOpen}
        onClose={modal.close}
        studentName={modal.target?.studentName ?? ''}
        rollNumber={modal.target?.rollNumber}
        scorecard={modal.scorecard}
        loading={modal.loading}
        loadError={modal.loadError}
      />
    </div>
  );
}
