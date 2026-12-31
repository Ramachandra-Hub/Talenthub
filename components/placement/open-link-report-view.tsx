'use client';

import { Card } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { formatMarks, formatScorePercentLabel } from '@/lib/format-score';
import { cn } from '@/lib/utils';
import type { PlacementScorecard } from '@/lib/placement/types';
import { CODING_RUBRIC_PARAMETERS } from '@/lib/exam-v2/coding-rubric';
import {
  openLinkMissingCodeLabel,
  openLinkReportNotes,
  openLinkStudentAnswerLabel,
  tidyOpenLinkScorecard,
} from '@/lib/placement/open-link-report';

function formatHms(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

export function OpenLinkReportView({
  scorecard: stored,
  compact,
  className,
}: {
  scorecard: PlacementScorecard;
  compact?: boolean;
  className?: string;
}) {
  const scorecard = tidyOpenLinkScorecard(stored);
  const notes = openLinkReportNotes(scorecard);
  const keptTotal = scorecard.openLinkMeta?.keptPercentage != null;
  const mcqMissing = Boolean(scorecard.openLinkMeta?.mcqAnswersMissing);
  const attempted = (scorecard.problemResults ?? []).filter((p) => p.sourceCode?.trim()).length;
  const mcqSection = scorecard.sections.find((section) => section.sectionId === 'technical');
  const codingSection = scorecard.sections.find((section) => section.sectionId === 'programming');
  const byTests = scorecard.candidate.customPaper?.codingScoring === 'tests';
  const sectionMarks = keptTotal ? 'Not recorded' : scorecard.sections
    .map((s, i) => `${String.fromCharCode(65 + i)} ${formatMarks(s.earned)}/${formatMarks(s.marks)}`)
    .join(' · ');

  return (
    <div className={cn('space-y-6', className)}>
      <Card className={cn('border-slate-200 shadow-sm', compact ? 'p-4' : 'p-6')}>
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#1e3a5f]">Open-link examination report</p>
        <h2 className={cn('mt-2 font-bold text-[#0c2340]', compact ? 'text-xl' : 'text-3xl')}>
          {scorecard.candidate.examName?.trim() || 'Open link examination'}
        </h2>
        <p className="mt-2 text-sm text-slate-700">
          {scorecard.candidate.fullName} · <span className="font-mono">{scorecard.candidate.hallTicket}</span>
          {scorecard.candidate.email ? ` · ${scorecard.candidate.email}` : ''}
          {scorecard.candidate.branch ? ` · ${scorecard.candidate.branch}` : ''}
          {scorecard.candidate.year ? ` · ${scorecard.candidate.year}` : ''}
        </p>
        <p className="mt-1 text-xs text-slate-500">
          Completed {new Date(scorecard.completedAt).toLocaleString()} · {formatHms(scorecard.totalElapsedSec)}
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <SummaryTile label="Marks acquired" value={`${formatMarks(scorecard.earnedMarks)} / ${formatMarks(scorecard.totalMarks)}`} />
          <SummaryTile label="Percentage" value={formatScorePercentLabel(scorecard.percentage)} />
          <SummaryTile
            label="Section marks"
            value={sectionMarks || '—'}
          />
        </div>
        {scorecard.gradingPending ? (
          <p role="status" className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950">
            The programs are saved and still being graded. Reopen this report in a minute to see the final marks.
          </p>
        ) : null}
        {notes.map((note) => (
          <p key={note} className="mt-3 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-950">
            {note}
          </p>
        ))}
      </Card>

      {mcqSection || scorecard.mcqReviews?.length ? (
      <Card className={cn('border-slate-200 shadow-sm', compact ? 'p-4' : 'p-6')}>
        <h3 className="text-lg font-bold text-slate-900">Section A · Question-wise MCQ report</h3>
        <p className="mt-1 text-sm text-slate-600">Each question shows the answer written by the student and the correct answer.</p>
        <div className="mt-4 space-y-3">
          {(scorecard.mcqReviews ?? []).map((row) => (
            <div key={row.position} className="rounded-lg border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <p className="font-semibold text-slate-900 whitespace-pre-wrap">
                  Q{row.position}. {row.question}
                </p>
                <p className="text-sm font-semibold tabular-nums text-slate-800">
                  {mcqMissing ? '—' : formatMarks(row.earned)} / {formatMarks(row.marks)}
                </p>
              </div>
              <ul className="mt-2 space-y-1 text-sm text-slate-700">
                {row.options.map((option, index) => {
                  const letter = String.fromCharCode(65 + index);
                  const chosen = row.studentAnswer === letter;
                  const correct = row.correctAnswer === letter;
                  return (
                    <li
                      key={`${row.position}-${letter}`}
                      className={cn(
                        'rounded-md px-2 py-1',
                        correct ? 'bg-emerald-50 text-emerald-900' : chosen ? 'bg-amber-50 text-amber-950' : '',
                      )}
                    >
                      {letter}. {option}
                      {chosen ? ' · student answer' : ''}
                      {correct ? ' · correct answer' : ''}
                    </li>
                  );
                })}
              </ul>
              <p className="mt-2 text-sm text-slate-700">
                Student answer: {row.studentAnswer ? `${row.studentAnswer}${row.studentAnswerText ? ` · ${row.studentAnswerText}` : ''}` : openLinkStudentAnswerLabel(scorecard)}
              </p>
              <p className="mt-1 text-sm text-emerald-800">
                Correct answer: {row.correctAnswer}{row.correctAnswerText ? ` · ${row.correctAnswerText}` : ''}
              </p>
            </div>
          ))}
        </div>
      </Card>
      ) : null}

      {codingSection || scorecard.problemResults?.length ? (
      <Card className={cn('border-slate-200 shadow-sm', compact ? 'p-4' : 'p-6')}>
        <h3 className="text-lg font-bold text-slate-900">Section {mcqSection ? 'B' : 'A'} · Coding evaluation</h3>
        <p className="mt-1 text-sm text-slate-600">
          {byTests
            ? 'Each program earns marks in proportion to the test cases it passed.'
            : 'Each program is scored with the same nine coding parameters, then scaled to that program’s marks.'}
        </p>
        {scorecard.codingAnalysis ? (
          <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold text-slate-900">
                Overall coding parameters <span className="font-normal text-slate-600">(average of {attempted} attempted program{attempted === 1 ? '' : 's'})</span>
              </p>
              <p className="text-sm font-bold tabular-nums text-[#0c2340]">
                {scorecard.codingAnalysis.aggregate.totalEarned} / {scorecard.codingAnalysis.aggregate.totalMax}
              </p>
            </div>
            <div className="space-y-2">
              {scorecard.codingAnalysis.aggregate.parameters.map((param) => (
                <ParameterRow key={param.id} label={param.label} earned={param.earned} max={param.maxPoints} />
              ))}
            </div>
          </div>
        ) : null}
        <div className="mt-4 space-y-4">
          {(scorecard.problemResults ?? []).map((problem) => (
            <div key={`${problem.position}-${problem.title}`} className="rounded-lg border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-semibold text-slate-900">
                    P{problem.position}. {problem.title}
                  </p>
                  <p className="mt-1 text-xs text-slate-600">
                    {problem.language ? `Language: ${problem.language} · ` : ''}
                    Tests {problem.passedTests}/{problem.totalTests || '—'} · {problem.status}
                  </p>
                </div>
                <p className="text-sm font-semibold tabular-nums text-slate-800">
                  {formatMarks(problem.earned)} / {formatMarks(problem.marks)}
                </p>
              </div>
              {problem.statement ? (
                <details className="mt-2 text-sm text-slate-700">
                  <summary className="cursor-pointer font-medium text-[#1e3a5f]">Question</summary>
                  <p className="mt-1 whitespace-pre-wrap">{problem.statement}</p>
                </details>
              ) : null}
              <p className="mt-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
                Student&apos;s code{problem.recovered ? ' · recovered from run history' : ''}
              </p>
              <pre className="mt-1 max-h-96 overflow-auto rounded-md bg-slate-950 p-3 text-xs text-slate-100 whitespace-pre-wrap">
                {problem.sourceCode?.trim() ? problem.sourceCode : openLinkMissingCodeLabel(scorecard)}
              </pre>
              {byTests || !problem.sourceCode?.trim() || scorecard.gradingPending ? null : (
              <div className="mt-3 space-y-2">
                {(problem.rubric?.parameters ?? CODING_RUBRIC_PARAMETERS.map((param) => ({ ...param, earned: 0 }))).map((param) => (
                  <ParameterRow key={param.id} label={param.label} earned={param.earned} max={param.maxPoints} />
                ))}
              </div>
              )}
            </div>
          ))}
        </div>
      </Card>
      ) : null}
    </div>
  );
}

function SummaryTile({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-1 text-sm font-bold text-[#0c2340]">{value}</p>
    </div>
  );
}

function ParameterRow({ label, earned, max }: { label: string; earned: number; max: number }) {
  const percent = max > 0 ? Math.round((earned / max) * 100) : 0;
  return (
    <div>
      <div className="mb-1 flex items-center justify-between gap-2 text-xs text-slate-700">
        <span>{label}</span>
        <span className="tabular-nums">
          {earned} / {max}
        </span>
      </div>
      <Progress value={percent} className="h-1.5" />
    </div>
  );
}
