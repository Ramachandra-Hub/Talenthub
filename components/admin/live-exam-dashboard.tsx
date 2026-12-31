'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { formatMarks } from '@/lib/format-score';
import { cn } from '@/lib/utils';
import { ADMIN_EXAM_TYPE_META } from '@/lib/admin/exam-type';
import { downloadTestReportPdf } from '@/lib/admin/export-test-report-pdf';
import { scheduleLabelForTestOverview } from '@/lib/admin/test-overview-report';
import { ElevateXLiveResultsPanel } from '@/components/admin/elevatex-live-results-panel';
import { ElevateXScorecardReportModal } from '@/components/admin/elevatex-scorecard-report-modal';
import { useElevateXScorecardModal } from '@/hooks/use-elevatex-scorecard-modal';
import type { TestReportsPayload } from '@/lib/admin/test-reports-data';
import type { AdminTestOverviewItem } from '@/lib/admin/tests-overview-data';

// A 5s refresh keeps the dashboard responsive without competing with 150
// simultaneous student progress/submission writes every 1.5 seconds.
const POLL_MS = 5000;
const AUTO_REPORT_STORAGE_KEY = 'prepindia-auto-slot-reports';

type LiveSchedule = {
  id: string;
  title: string;
  test_id: string;
  status: string;
  starts_at: string;
  ends_at: string | null;
  slot_number?: number | null;
};

type EndedReportMeta = {
  schedule_id: string;
  slot_number: number | null;
  title: string;
  test_id: string;
  exam_type: keyof typeof ADMIN_EXAM_TYPE_META;
  ends_at: string | null;
};

type LiveBoardEntry = {
  attempt_id: string;
  user_id: string;
  roll_number: string;
  student_name: string;
  score: number;
  earned_marks?: number | null;
  total_marks?: number | null;
  status: string;
  submitted_at: string | null;
  updated_at: string;
  rank: number;
  branch?: string;
  camera_required?: boolean | null;
  started_at?: string | null;
  attempt_number?: number;
  grading_pending?: boolean;
  answered?: number;
  programs?: number;
};

type LiveBoard = {
  schedule: LiveSchedule;
  test_title: string;
  entries: LiveBoardEntry[];
  submitted_count: number;
  in_progress_count: number;
  highest_score?: number;
  top_scorer?: {
    student_name: string;
    roll_number: string;
    score: number;
  } | null;
  open_link?: { exam_id: string; has_no_camera_link: boolean; joined: number; mcq_count: number; program_count: number };
};

type LiveWritingEntry = LiveBoardEntry & {
  schedule_id: string;
  schedule_title: string;
  test_title: string;
};

type LiveExamDashboardProps = {
  /** Wait before polling so initial admin stats can use the DB connection first. */
  deferPollMs?: number;
};

function readDownloadedReportIds(): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = sessionStorage.getItem(AUTO_REPORT_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as string[];
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch {
    return new Set();
  }
}

function markReportDownloaded(scheduleId: string): void {
  const ids = readDownloadedReportIds();
  ids.add(scheduleId);
  sessionStorage.setItem(AUTO_REPORT_STORAGE_KEY, JSON.stringify([...ids]));
}

async function downloadSlotReport(meta: EndedReportMeta, testTitle: string): Promise<boolean> {
  const q = new URLSearchParams({
    examType: meta.exam_type,
    testId: meta.test_id,
    scheduleId: meta.schedule_id,
  });
  const res = await fetch(`/api/admin/test-reports?${q.toString()}`, {
    credentials: 'include',
    cache: 'no-store',
  });
  if (!res.ok) return false;
  const payload = (await res.json()) as TestReportsPayload;
  if (payload.rows.length === 0) return false;

  const overviewItem: AdminTestOverviewItem = {
    id: `schedule:${meta.schedule_id}`,
    test_id: meta.test_id,
    title: testTitle,
    kind: 'faculty_schedule',
    kind_label: meta.slot_number ? `Slot ${meta.slot_number}` : 'Exam',
    status: 'ended',
    status_label: 'Ended',
    departments: [],
    years: [],
    starts_at: meta.ends_at,
    ends_at: meta.ends_at,
    notice: null,
    description: null,
    duration_minutes: null,
    topic: null,
    slot_number: meta.slot_number,
    faculty_department: null,
    students_attempted: 0,
    students_writing: 0,
    completed_attempts: 0,
    total_attempts: 0,
    departments_attempted: [],
    avg_score: null,
    can_end: false,
  };

  downloadTestReportPdf({
    examLabel: ADMIN_EXAM_TYPE_META[meta.exam_type].label,
    testName: testTitle,
    scheduleLabel: scheduleLabelForTestOverview(overviewItem),
    rows: payload.rows,
    summary: payload.summary,
  });
  return true;
}

const SERIF = { fontFamily: "var(--font-hub-display), 'Libre Baskerville', Georgia, serif" };

const SHORT_BRANCH: Record<string, string> = {
  'Civil Engineering': 'Civil',
  'Mechanical Engineering': 'Mechanical',
  'Electrical & Electronics Engineering': 'EEE',
  'Electronics & Communication Engineering': 'ECE',
  'Computer Science Engineering': 'CSE',
  'Computer Science Engineering (Cyber Security)': 'CSE Cyber Security',
  'Computer Science Engineering (Internet of Things)': 'CSE IoT',
  'Artificial Intelligence and Data Science': 'AI & DS',
  'Artificial Intelligence & Machine Learning': 'AI & ML',
  'Master of Computer Applications (MCA)': 'MCA',
};
const shortBranch = (b?: string) => (b ? SHORT_BRANCH[b] ?? b : '');
const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true }).toLowerCase();
const percent = (n: number) => `${(Math.round(n * 10) / 10).toFixed(1)}%`;
const canReport = (e: LiveBoardEntry) => Boolean(e.submitted_at) && !e.attempt_id.startsWith('session-');
const linkLabel = (e: LiveBoardEntry) => (e.camera_required == null ? '' : e.camera_required ? 'With camera' : 'Without camera');

type LinkFilter = 'all' | 'camera' | 'no-camera';
type ViewFilter = 'all' | 'submitted' | 'writing';

function Segmented<T extends string>({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: T;
  onChange: (v: T) => void;
  options: Array<[T, string, number]>;
}) {
  return (
    <div role="group" aria-label={label} className="flex w-full overflow-hidden rounded-[4px] border border-[#cfc8b8] bg-white sm:inline-flex sm:w-auto">
      {options.map(([key, text, count], i) => (
        <button
          key={key}
          type="button"
          aria-pressed={value === key}
          onClick={() => onChange(key)}
          className={cn(
            'flex-1 px-2 py-1.5 text-[13px] leading-tight transition-colors sm:whitespace-nowrap sm:px-3 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#a8822f]',
            i > 0 && 'border-l border-[#cfc8b8]',
            value === key ? 'bg-[#10243f] text-white' : 'text-[#3d4a5c] hover:bg-[#f3efe6]',
          )}
        >
          {text} <span className={cn('ml-1 tabular-nums', value === key ? 'text-[#d9bd7a]' : 'text-[#7b8494]')}>{count}</span>
        </button>
      ))}
    </div>
  );
}

function Leader({ entry, place, onOpen }: { entry: LiveBoardEntry | undefined; place: 1 | 2 | 3; onOpen: (e: LiveBoardEntry) => void }) {
  const first = place === 1;
  const accent = { 1: '#c9a24d', 2: '#8d97a5', 3: '#a56a43' }[place];
  const clickable = entry ? canReport(entry) : false;
  const body = (
    <>
      <span className="absolute inset-x-0 top-0 h-[3px]" style={{ background: accent }} aria-hidden />
      <span className={cn('block text-[44px] leading-none', first ? 'text-[#d9bd7a]' : 'text-[#10243f]/80')} style={SERIF}>
        {place}
      </span>
      {entry ? (
        <span className="block min-w-0 flex-1">
          <span className={cn('block truncate text-lg leading-snug', first ? 'text-white' : 'text-[#10243f]')} style={SERIF}>
            {entry.student_name}
          </span>
          <span className={cn('mt-0.5 block truncate text-xs', first ? 'text-[#b9c4d3]' : 'text-[#667085]')}>
            <span className="font-mono">{entry.roll_number || '—'}</span>
            {entry.branch ? ` · ${shortBranch(entry.branch)}` : ''}
          </span>
          <span className="mt-3 flex items-baseline gap-2 sm:mt-5">
            <span className={cn('text-[28px] leading-none tabular-nums', first ? 'text-white' : 'text-[#10243f]')} style={SERIF}>
              {entry.total_marks ? formatMarks(entry.earned_marks) : percent(entry.score)}
            </span>
            {entry.total_marks ? (
              <span className={cn('text-sm tabular-nums', first ? 'text-[#b9c4d3]' : 'text-[#667085]')}>
                / {formatMarks(entry.total_marks)} · {percent(entry.score)}
              </span>
            ) : null}
          </span>
          <span className={cn('mt-2 block text-xs', first ? 'text-[#b9c4d3]' : 'text-[#667085]')}>
            {[
              entry.grading_pending ? 'Programs being graded' : entry.submitted_at ? `Submitted ${clock(entry.submitted_at)}` : 'Still writing',
              linkLabel(entry),
              entry.attempt_number === 2 ? '2nd attempt' : '',
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </span>
      ) : (
        <span className={cn('block self-center text-sm', first ? 'text-[#b9c4d3]' : 'text-[#7b8494]')}>Open place</span>
      )}
    </>
  );
  const cls = cn(
    'relative flex w-full items-start gap-5 overflow-hidden px-5 py-5 text-left transition-colors sm:px-6 sm:py-7',
    first ? 'bg-[#10243f]' : 'bg-white',
  );
  return clickable && entry ? (
    <button type="button" onClick={() => onOpen(entry)} aria-label={`Open report for ${entry.student_name}, rank ${place}`} className={cn(cls, first ? 'hover:bg-[#18304f]' : 'hover:bg-[#faf8f3]')}>
      {body}
    </button>
  ) : (
    <div className={cls}>{body}</div>
  );
}

export function LiveExamDashboard({ deferPollMs = 0 }: LiveExamDashboardProps) {
  const [schedules, setSchedules] = useState<LiveSchedule[]>([]);
  const [boards, setBoards] = useState<LiveBoard[]>([]);
  const [endedSchedules, setEndedSchedules] = useState<LiveSchedule[]>([]);
  const [endedBoards, setEndedBoards] = useState<LiveBoard[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [writingNow, setWritingNow] = useState<LiveWritingEntry[]>([]);
  const [live, setLive] = useState(false);
  const [refreshedAt, setRefreshedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const prevLiveIdsRef = useRef<Set<string>>(new Set());
  const scorecardModal = useElevateXScorecardModal();

  const showingLive = live && schedules.length > 0;
  const activeSchedules = showingLive ? schedules : endedSchedules;
  const activeBoards = showingLive ? boards : endedBoards;

  const board = useMemo(
    () => activeBoards.find((b) => b.schedule.id === selectedId) ?? activeBoards[0] ?? null,
    [activeBoards, selectedId],
  );

  const maybeAutoDownloadEndedSlots = useCallback(
    async (prevLiveIds: Set<string>, ended: EndedReportMeta[], endedBoardList: LiveBoard[]) => {
      const downloaded = readDownloadedReportIds();
      const now = Date.now();
      for (const meta of ended) {
        if (downloaded.has(meta.schedule_id)) continue;
        const wasLive = prevLiveIds.has(meta.schedule_id);
        const endMs = meta.ends_at ? new Date(meta.ends_at).getTime() : 0;
        const endedRecently =
          endMs > 0 && !Number.isNaN(endMs) && now - endMs < 15 * 60 * 1000;
        if (!wasLive && !endedRecently) continue;
        const boardMatch = endedBoardList.find((b) => b.schedule.id === meta.schedule_id);
        const testTitle = boardMatch?.test_title ?? meta.title;
        const ok = await downloadSlotReport(meta, testTitle);
        if (ok) markReportDownloaded(meta.schedule_id);
      }
    },
    [],
  );

  const refresh = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/live-dashboard', {
        credentials: 'include',
        cache: 'no-store',
      });
      if (!res.ok) {
        setFetchError('Could not load live dashboard');
        return;
      }

      const json = (await res.json()) as {
        live?: boolean;
        schedules?: LiveSchedule[];
        boards?: LiveBoard[];
        ended_schedules?: LiveSchedule[];
        ended_boards?: LiveBoard[];
        ended_reports?: EndedReportMeta[];
        writing_now?: LiveWritingEntry[];
        elevatex_submitted_count?: number;
        elevatex_in_progress_count?: number;
        refreshed_at?: string;
      };

      setFetchError(null);
      const list = json.schedules ?? [];
      const isLive = Boolean(json.live) && list.length > 0;
      const liveBoards = json.boards?.length ? json.boards : [];
      const endedList = json.ended_schedules ?? [];
      const endedBoardList = json.ended_boards ?? [];
      const endedMeta = json.ended_reports ?? [];

      const currentLiveIds = new Set(list.map((s) => s.id));
      const prevLiveIds = prevLiveIdsRef.current;
      void maybeAutoDownloadEndedSlots(prevLiveIds, endedMeta, endedBoardList);
      prevLiveIdsRef.current = currentLiveIds;

      setLive(isLive);
      setSchedules(list);
      setBoards(liveBoards);
      setEndedSchedules(endedList);
      setEndedBoards(endedBoardList);
      setWritingNow(json.writing_now ?? []);
      setRefreshedAt(json.refreshed_at ?? new Date().toISOString());

      const visibleList = isLive ? list : endedList;
      if (visibleList.length === 0) {
        setSelectedId('');
        return;
      }

      setSelectedId((prev) => {
        if (prev && visibleList.some((s) => s.id === prev)) return prev;
        return visibleList[0]?.id ?? '';
      });
    } catch {
      setFetchError('Could not load live dashboard');
    } finally {
      setLoading(false);
    }
  }, [maybeAutoDownloadEndedSlots]);

  useEffect(() => {
    let cancelled = false;
    const startDelay = window.setTimeout(() => {
      if (!cancelled) void refresh();
    }, Math.max(0, deferPollMs));

    return () => {
      cancelled = true;
      window.clearTimeout(startDelay);
    };
  }, [refresh, deferPollMs]);

  useEffect(() => {
    if (!live && !loading) return undefined;

    const tick = () => {
      if (document.visibilityState === 'visible') void refresh();
    };

    let timer: ReturnType<typeof setInterval> | undefined;
    const startTimer = window.setTimeout(() => {
      timer = setInterval(tick, POLL_MS);
    }, Math.max(0, deferPollMs));

    const onVisible = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearTimeout(startTimer);
      if (timer) clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [refresh, deferPollMs, live, loading]);

  const [linkFilter, setLinkFilter] = useState<LinkFilter>('all');
  const [view, setView] = useState<ViewFilter>('all');
  const [branch, setBranch] = useState('all');
  const [query, setQuery] = useState('');
  const [showLegacy, setShowLegacy] = useState(false);

  const openLink = board?.open_link;
  const all = useMemo(() => board?.entries ?? [], [board?.entries]);
  const branches = useMemo(() => [...new Set(all.map((e) => e.branch).filter((b): b is string => Boolean(b)))].sort(), [all]);
  const inBranch = useMemo(() => (branch === 'all' ? all : all.filter((e) => e.branch === branch)), [all, branch]);
  const withCamera = inBranch.filter((e) => e.camera_required === true).length;
  const withoutCamera = inBranch.filter((e) => e.camera_required === false).length;

  // Ranks follow the chosen link and branch, so each group has its own standings.
  const entries = useMemo(() => {
    const list = inBranch.filter((e) => linkFilter === 'all' || e.camera_required === (linkFilter === 'camera'));
    const sorted = [...list].sort(
      (a, b) =>
        (openLink ? Number(Boolean(b.submitted_at)) - Number(Boolean(a.submitted_at)) : 0) ||
        b.score - a.score ||
        (openLink ? a.rank - b.rank : a.roll_number.localeCompare(b.roll_number, undefined, { numeric: true })),
    );
    return sorted.map((e, i) => ({ ...e, rank: i + 1 }));
  }, [inBranch, linkFilter, openLink]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries.filter(
      (e) =>
        (view === 'all' || (view === 'submitted') === Boolean(e.submitted_at)) &&
        (!q || e.student_name.toLowerCase().includes(q) || e.roll_number.toLowerCase().includes(q)),
    );
  }, [entries, view, query]);

  if (loading) {
    return (
      <section className="mb-8 rounded-md border border-[#ddd6c7] bg-[#faf8f3] px-6 py-8">
        <p className="text-lg text-[#10243f]" style={SERIF}>Live leaderboard</p>
        <p className="mt-1 text-sm text-[#667085]">Checking for live examinations…</p>
      </section>
    );
  }

  if (fetchError && !showingLive) {
    return (
      <section role="alert" className="mb-8 flex flex-wrap items-center justify-between gap-3 rounded-md border border-[#e3c4bd] bg-[#fbf1ee] px-5 py-4 text-sm text-[#8a2f20]">
        {fetchError}
        <button type="button" className="font-semibold underline underline-offset-4" onClick={() => void refresh()}>Try again</button>
      </section>
    );
  }

  if (!showingLive) {
    return (
      <section className="mb-8 rounded-md border border-[#ddd6c7] bg-[#faf8f3] px-6 py-8">
        <p className="text-lg text-[#10243f]" style={SERIF}>Live leaderboard</p>
        <p className="mt-1 text-sm text-[#667085]">
          No examinations are live right now. Open <strong>Tests</strong> or <strong>Exam schedules</strong> to go live, and students will appear here while they write.
        </p>
      </section>
    );
  }

  const submittedEntries = entries.filter((e) => e.submitted_at);
  const writingEntries = entries.filter((e) => !e.submitted_at);
  const leaders = submittedEntries.length ? submittedEntries : writingEntries.filter((e) => e.score > 0);
  const scored = submittedEntries.length ? submittedEntries : entries;
  const average = scored.length ? scored.reduce((sum, e) => sum + e.score, 0) / scored.length : null;
  const highest = scored.length ? Math.max(...scored.map((e) => e.score)) : null;
  const pending = submittedEntries.filter((e) => e.grading_pending).length;
  const showLinks = Boolean(openLink && (openLink.has_no_camera_link || all.some((e) => e.camera_required === false)));

  const openFullReport = (entry: LiveBoardEntry) => {
    if (!canReport(entry)) return;
    void scorecardModal.open({
      attemptId: entry.attempt_id,
      studentName: entry.student_name,
      rollNumber: entry.roll_number || undefined,
    });
  };

  const downloadCsv = () => {
    const cell = (v: unknown) => {
      let s = String(v ?? '');
      // Stops spreadsheet formulas typed into the public join form.
      if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
      return `"${s.replace(/"/g, '""')}"`;
    };
    const lines = [
      ['Rank', 'Name', 'Roll number', 'Branch', 'Link', 'Attempt', 'Status', 'Marks', 'Out of', 'Percentage', 'Submitted at'],
      ...visible.map((e) => [
        e.rank,
        e.student_name,
        e.roll_number,
        e.branch ?? '',
        linkLabel(e),
        e.attempt_number ?? 1,
        e.submitted_at ? (e.grading_pending ? 'Grading' : 'Submitted') : 'Writing',
        e.earned_marks ?? '',
        e.total_marks ?? '',
        e.score,
        e.submitted_at ? new Date(e.submitted_at).toLocaleString('en-IN') : '',
      ]),
    ];
    const url = URL.createObjectURL(new Blob(['\ufeff' + lines.map((l) => l.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `leaderboard${linkFilter === 'all' ? '' : linkFilter === 'camera' ? '-with-camera' : '-without-camera'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const sessionStartsAt = board?.schedule.starts_at ?? schedules[0]?.starts_at ?? null;
  const cols = openLink
    ? 'md:grid-cols-[3rem_minmax(0,2.2fr)_minmax(0,1.1fr)_8.5rem_minmax(0,1.5fr)_7rem_4.5rem]'
    : 'md:grid-cols-[3rem_minmax(0,2fr)_minmax(0,1.5fr)_8rem_4.5rem]';
  const stats: Array<[string, string | number, string?]> = [
    ['Writing now', writingEntries.length, schedules.length > 1 ? `${writingNow.length} across all exams` : undefined],
    ['Submitted', submittedEntries.length, pending ? `${pending} still being graded` : undefined],
    ['Average', average == null ? '—' : percent(average), submittedEntries.length ? 'of submitted papers' : 'so far'],
    ['Highest', highest == null ? '—' : percent(highest), leaders[0]?.student_name],
  ];

  return (
    <>
    <section aria-label="Live leaderboard" className="mb-8 overflow-hidden rounded-md border border-[#d6cfbf] bg-[#faf8f3] text-[#10243f] shadow-[0_1px_2px_rgba(16,36,63,0.06),0_12px_32px_-20px_rgba(16,36,63,0.35)]">
      <header className="border-b-4 border-[#c9a24d] bg-[#10243f] px-5 py-6 sm:px-8 sm:py-7">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            <p className="flex items-center gap-2 text-[13px] text-[#d9bd7a]">
              <span className="relative flex h-2 w-2" aria-hidden>
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#e5644f] opacity-60 motion-reduce:animate-none" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-[#e5644f]" />
              </span>
              Live leaderboard
            </p>
            <h2 className="mt-2 text-2xl font-normal leading-tight text-white sm:text-[32px]" style={SERIF}>
              {board?.test_title ?? 'Exam session'}
            </h2>
            {board ? (
              <p className="mt-2 text-sm text-[#b9c4d3]">
                {board.schedule.slot_number && !openLink ? `Slot ${board.schedule.slot_number} · ` : ''}
                {new Date(board.schedule.starts_at).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}, {clock(board.schedule.starts_at)}
                {board.schedule.ends_at ? ` to ${clock(board.schedule.ends_at)}` : ''}
              </p>
            ) : null}
          </div>
          <div className="shrink-0 text-[13px] text-[#b9c4d3] sm:text-right">
            {openLink ? (
              <Link href={`/admin/reports?type=open-link&exam=${openLink.exam_id}`} className="inline-block rounded-[4px] border border-[#c9a24d]/70 px-3.5 py-2 text-[#f1e3c0] transition-colors hover:bg-[#c9a24d] hover:text-[#10243f]">
                Open full reports
              </Link>
            ) : null}
            <p className="mt-2 tabular-nums" role="status">
              {fetchError ? 'Connection lost. Retrying…' : refreshedAt ? `Updated ${new Date(refreshedAt).toLocaleTimeString('en-IN')}` : ''}
            </p>
          </div>
        </div>
        {activeSchedules.length > 1 ? (
          <div className="mt-5 flex flex-wrap gap-2">
            {activeBoards.map((b) => (
              <button
                key={b.schedule.id}
                type="button"
                aria-pressed={b.schedule.id === board?.schedule.id}
                onClick={() => {
                  setSelectedId(b.schedule.id);
                  setBranch('all');
                  setLinkFilter('all');
                }}
                className={cn(
                  'rounded-[4px] border px-3 py-1.5 text-[13px]',
                  b.schedule.id === board?.schedule.id ? 'border-white bg-white text-[#10243f]' : 'border-white/25 text-[#d5dce6] hover:border-white/60',
                )}
              >
                {b.schedule.slot_number && !b.open_link ? `Slot ${b.schedule.slot_number} · ` : ''}{b.test_title} · {b.in_progress_count} writing
              </button>
            ))}
          </div>
        ) : null}
      </header>

      {board ? (
        <>
          <dl className="grid grid-cols-2 border-b border-[#e4ded1] bg-white md:grid-cols-4">
            {stats.map(([label, value, note], i) => (
              <div key={label} className={cn('min-w-0 px-5 py-4 sm:px-8', i % 2 === 1 && 'border-l border-[#e4ded1]', i > 1 && 'border-t border-[#e4ded1] md:border-t-0', i === 2 && 'md:border-l')}>
                <dt className="text-[13px] text-[#667085]">{label}</dt>
                <dd className="mt-1 text-[26px] leading-tight tabular-nums" style={SERIF}>{value}</dd>
                {note ? <dd className="truncate text-xs text-[#7b8494]">{note}</dd> : null}
              </div>
            ))}
          </dl>

          <div className="space-y-6 px-4 py-6 sm:px-8">
            {openLink ? (
              <div className="flex flex-wrap items-center gap-3">
                {showLinks ? (
                  <Segmented<LinkFilter>
                    label="Filter by link"
                    value={linkFilter}
                    onChange={setLinkFilter}
                    options={[['all', 'Both links', inBranch.length], ['camera', 'With camera', withCamera], ['no-camera', 'Without camera', withoutCamera]]}
                  />
                ) : null}
                {branches.length ? (
                  <select aria-label="Filter by branch" value={branch} onChange={(e) => setBranch(e.target.value)} className="h-[34px] max-w-full rounded-[4px] border border-[#cfc8b8] bg-white px-2.5 text-[13px] text-[#3d4a5c]">
                    <option value="all">All branches</option>
                    {branches.map((b) => <option key={b} value={b}>{b}</option>)}
                  </select>
                ) : null}
              </div>
            ) : null}

            {leaders.length ? (
              <div>
                <h3 className="mb-3 text-base font-normal text-[#10243f]" style={SERIF}>
                  {submittedEntries.length ? 'Leading the standings' : 'Leading so far'}
                </h3>
                <div className="grid gap-px overflow-hidden rounded-[4px] border border-[#d6cfbf] bg-[#d6cfbf] lg:grid-cols-[1.15fr_1fr_1fr]">
                  {([1, 2, 3] as const).map((place) => (
                    <Leader key={place} place={place} entry={leaders[place - 1]} onOpen={openFullReport} />
                  ))}
                </div>
              </div>
            ) : null}

            <div>
              <div className="mb-3 flex flex-wrap items-center gap-3">
                <Segmented<ViewFilter>
                  label="Filter by status"
                  value={view}
                  onChange={setView}
                  options={[['all', 'Everyone', entries.length], ['submitted', 'Submitted', submittedEntries.length], ['writing', 'Writing', writingEntries.length]]}
                />
                <div className="flex w-full gap-2 sm:ml-auto sm:w-auto">
                  <input
                    type="search"
                    aria-label="Search leaderboard"
                    placeholder="Search name or roll number"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    className="h-[34px] min-w-0 flex-1 rounded-[4px] border border-[#cfc8b8] bg-white px-3 text-[13px] text-[#10243f] placeholder:text-[#8a92a0] focus:border-[#10243f] focus:outline-none sm:w-56"
                  />
                  <button type="button" disabled={!visible.length} onClick={downloadCsv} className="h-[34px] shrink-0 rounded-[4px] border border-[#cfc8b8] bg-white px-3 text-[13px] text-[#10243f] hover:border-[#10243f] disabled:opacity-50">
                    Download CSV
                  </button>
                </div>
              </div>

              <div className="overflow-hidden rounded-[4px] border border-[#d6cfbf] bg-white">
                <div className={cn('hidden gap-3 border-b border-[#10243f] bg-[#f3efe6] px-4 py-2.5 text-xs font-semibold text-[#4a5568] md:grid', cols)}>
                  <span>Rank</span>
                  <span>Student</span>
                  {openLink ? <span>Branch</span> : null}
                  {openLink ? <span>Link</span> : null}
                  <span>Score</span>
                  <span>Status</span>
                  <span className="sr-only">Report</span>
                </div>
                {visible.length === 0 ? (
                  <p className="px-4 py-14 text-center text-sm text-[#667085]">
                    {all.length === 0 ? 'No one has started yet. Students appear here as soon as they begin.' : 'No students match these filters.'}
                  </p>
                ) : (
                  <ol className="max-h-[560px] divide-y divide-[#eee9df] overflow-y-auto">
                    {visible.map((entry) => {
                      const done = Boolean(entry.submitted_at);
                      const reportable = canReport(entry);
                      const progress = openLink && !done
                        ? [openLink.mcq_count ? `${entry.answered ?? 0}/${openLink.mcq_count} MCQs` : '', openLink.program_count ? `${entry.programs ?? 0}/${openLink.program_count} programs` : ''].filter(Boolean).join(' · ')
                        : '';
                      return (
                        <li key={entry.attempt_id} className={cn('grid grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 px-4 py-3 text-sm hover:bg-[#faf8f3]', cols)}>
                          <span className={cn('text-base tabular-nums', entry.rank <= 3 && (done || !openLink) ? 'text-[#94701f]' : 'text-[#7b8494]')} style={SERIF}>{entry.rank}</span>
                          <div className="min-w-0">
                            <p className="font-semibold text-[#10243f] md:truncate">
                              {entry.student_name}
                              {entry.attempt_number === 2 ? <span className="ml-2 rounded-[3px] border border-[#c9a24d] px-1.5 py-px align-middle text-[11px] font-medium text-[#7d5d18]">2nd attempt</span> : null}
                            </p>
                            <p className="text-xs text-[#667085] md:truncate">
                              <span className="font-mono">{entry.roll_number || '—'}</span>
                              {openLink ? <span className="md:hidden"> · {[shortBranch(entry.branch), linkLabel(entry)].filter(Boolean).join(' · ')}</span> : null}
                            </p>
                          </div>
                          {openLink ? <span className="hidden truncate text-[#3d4a5c] md:block" title={entry.branch}>{shortBranch(entry.branch) || '—'}</span> : null}
                          {openLink ? (
                            <span className="hidden items-center gap-2 text-[13px] text-[#3d4a5c] md:flex">
                              <span aria-hidden className={cn('h-2 w-2 shrink-0 rounded-full', entry.camera_required === false ? 'border-[1.5px] border-[#7b8494]' : 'bg-[#2f5d8a]')} />
                              {linkLabel(entry) || '—'}
                            </span>
                          ) : null}
                          <div className="text-right md:text-left">
                            <p className="flex items-baseline justify-end gap-1.5 tabular-nums md:justify-between">
                              <span className="font-semibold">
                                {entry.total_marks ? <>{formatMarks(entry.earned_marks)}<span className="font-normal text-[#7b8494]"> / {formatMarks(entry.total_marks)}</span></> : percent(entry.score)}
                              </span>
                              {entry.total_marks ? <span className="hidden text-xs text-[#667085] md:inline">{percent(entry.score)}</span> : null}
                            </p>
                            <div className="mt-1.5 hidden h-[3px] bg-[#eee9df] md:block" aria-hidden>
                              <div className={cn('h-full transition-[width] duration-500', done ? 'bg-[#10243f]' : 'bg-[#c9a24d]')} style={{ width: `${Math.min(100, Math.max(0, entry.score))}%` }} />
                            </div>
                            {progress ? <p className="mt-1 hidden text-[11px] text-[#7b8494] md:block">{progress}</p> : null}
                          </div>
                          <div className="col-start-2 text-xs md:col-start-auto">
                            <p className={cn('font-semibold', !done ? 'text-[#94701f]' : entry.grading_pending ? 'text-[#667085]' : 'text-[#2c6a4f]')}>
                              {!done ? 'Writing' : entry.grading_pending ? 'Grading' : 'Submitted'}
                            </p>
                            <p className="tabular-nums text-[#7b8494]">
                              {entry.submitted_at ? clock(entry.submitted_at) : entry.started_at ? `since ${clock(entry.started_at)}` : ''}
                            </p>
                          </div>
                          <div className="text-right">
                            {reportable ? (
                              <button type="button" onClick={() => openFullReport(entry)} aria-label={`Full report for ${entry.student_name}`} className="text-[13px] font-semibold text-[#1f4a7a] underline decoration-[#1f4a7a]/30 underline-offset-4 hover:decoration-[#1f4a7a]">
                                Report
                              </button>
                            ) : null}
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                )}
              </div>
              {openLink && writingEntries.length ? (
                <p className="mt-2 text-xs text-[#7b8494]">Scores for students still writing count MCQs only. Programs are graded after submission.</p>
              ) : null}
            </div>
          </div>
        </>
      ) : null}
    </section>

    {openLink && !showLegacy ? (
      <p className="-mt-5 mb-8 text-right">
        <button type="button" onClick={() => setShowLegacy(true)} className="text-xs text-[#667085] underline underline-offset-4">
          Show ElevateX session controls
        </button>
      </p>
    ) : (
      <ElevateXLiveResultsPanel
        className="mb-8"
        sessionStartsAt={sessionStartsAt}
      />
    )}

    <ElevateXScorecardReportModal
      open={scorecardModal.isOpen}
      onClose={scorecardModal.close}
      studentName={scorecardModal.target?.studentName ?? ''}
      rollNumber={scorecardModal.target?.rollNumber}
      scorecard={scorecardModal.scorecard}
      loading={scorecardModal.loading}
      loadError={scorecardModal.loadError}
    />
    </>
  );
}
