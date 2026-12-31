import { buildCodingDeepAnalysis, emptyCodingRubricReport } from '@/lib/exam-v2/coding-rubric';
import type { OpenLinkReportMeta, PlacementScorecard } from '@/lib/placement/types';

export function isOpenLinkScorecard(scorecard: PlacementScorecard | null | undefined): boolean {
  return Boolean(scorecard && (scorecard.reportKind === 'open-link' || scorecard.candidate.openLinkPaper));
}

const round2 = (n: number) => Math.round(n * 100) / 100;

function readiness(percent: number): PlacementScorecard['placementReadiness'] {
  if (percent >= 80) return 'Excellent';
  if (percent >= 65) return 'Strong';
  if (percent >= 45) return 'Developing';
  return 'Needs work';
}

/** Apply what is known about how an attempt was closed or recovered. Safe to apply again. */
export function withOpenLinkMeta(card: PlacementScorecard, meta: OpenLinkReportMeta | undefined): PlacementScorecard {
  if (!meta) return card;
  let next: PlacementScorecard = { ...card, openLinkMeta: meta };
  if (meta.recoveredCode) {
    next.problemResults = next.problemResults?.map((p) => (p.sourceCode ? { ...p, recovered: true } : p));
  }
  if (meta.keptMcqSection) {
    const kept = meta.keptMcqSection;
    next.sections = next.sections.map((s) =>
      s.sectionId === 'technical'
        ? { ...s, earned: kept.earned, percent: kept.percent, correct: kept.correct, wrong: kept.wrong, skipped: kept.skipped }
        : s,
    );
    const earnedMarks = round2(next.sections.reduce((sum, s) => sum + s.earned, 0));
    const percentage = next.totalMarks > 0 ? round2((earnedMarks / next.totalMarks) * 100) : 0;
    next = { ...next, earnedMarks, percentage, employabilityScore: percentage, technicalRating: percentage, placementReadiness: readiness(percentage) };
  } else if (meta.keptPercentage != null) {
    const percentage = round2(meta.keptPercentage);
    next = {
      ...next,
      earnedMarks: round2((percentage / 100) * next.totalMarks),
      percentage,
      employabilityScore: percentage,
      technicalRating: percentage,
      placementReadiness: readiness(percentage),
    };
  }
  return next;
}

/** Older reports gave empty programs a few points; show those as not attempted. */
export function tidyOpenLinkScorecard(card: PlacementScorecard): PlacementScorecard {
  if (!isOpenLinkScorecard(card) || !card.problemResults?.length) return card;
  if (card.candidate.customPaper?.codingScoring === 'tests') return card;
  const problemResults = card.problemResults.map((p) =>
    p.sourceCode?.trim() && !card.gradingPending ? p : { ...p, rubric: emptyCodingRubricReport() },
  );
  const rows = problemResults
    .filter((p) => p.sourceCode?.trim() && !card.gradingPending && p.rubric)
    .map((p) => ({ questionId: String(p.position), title: p.title, rubric: p.rubric! }));
  return { ...card, problemResults, codingAnalysis: buildCodingDeepAnalysis(rows) };
}

export function openLinkReportNotes(card: PlacementScorecard): string[] {
  const meta = card.openLinkMeta;
  if (!meta) return [];
  const notes: string[] = [];
  if (meta.closedByServer) {
    notes.push('The student did not submit before time ran out, so the server closed this attempt with the answers saved automatically during the exam.');
  }
  if (meta.mcqAnswersMissing) {
    notes.push(
      meta.keptMcqSection
        ? 'The individual MCQ answers were not saved for this attempt. The MCQ marks recorded at submission are kept.'
        : `The individual MCQ answers were not saved for this attempt. The overall score is the ${meta.keptPercentage ?? 0}% recorded during the exam.`,
    );
  }
  if (meta.recoveredCode) {
    notes.push('Programs were recovered from the code this student ran during the exam. Code that was typed but never run could not be recovered.');
  }
  return notes;
}

export function openLinkStudentAnswerLabel(card: PlacementScorecard): string {
  return card.openLinkMeta?.mcqAnswersMissing ? 'Not saved' : 'Not answered';
}

export function openLinkMissingCodeLabel(card: PlacementScorecard): string {
  return card.openLinkMeta?.historyChecked || card.openLinkMeta?.recoveredCode
    ? 'No program found in the run history.'
    : 'No program submitted.';
}
