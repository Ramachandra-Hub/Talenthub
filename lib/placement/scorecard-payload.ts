import { isElevateXAttemptTitle, isElevateXTestId } from '@/lib/elevatex';
import type { PlacementScorecard } from '@/lib/placement/types';

export const ELEVATEX_SCORECARD_ANSWERS_TYPE = 'elevatex_scorecard_v1';
export const EXAM_SCORECARD_ANSWERS_TYPE = 'exam_scorecard_v1';

export function encodeElevateXScorecardAnswers(
  scorecard: PlacementScorecard,
  extras?: { __proctor?: Record<string, unknown> },
): Record<string, unknown> {
  return {
    _type: ELEVATEX_SCORECARD_ANSWERS_TYPE,
    scorecard,
    ...(extras?.__proctor ? { __proctor: extras.__proctor } : {}),
  };
}

function finiteNumber(value: unknown): number | null {
  const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  return Number.isFinite(n) ? n : null;
}

/** Keep marks and the percentage of marks acquired numeric so reports never render blank. */
export function normalizePlacementScorecard(scorecard: PlacementScorecard): PlacementScorecard {
  const sections = Array.isArray(scorecard.sections) ? scorecard.sections : [];
  const earnedFromSections = sections.reduce((sum, section) => sum + (finiteNumber(section.earned) ?? 0), 0);
  const marksFromSections = sections.reduce((sum, section) => sum + (finiteNumber(section.marks) ?? 0), 0);
  const earnedMarks = finiteNumber(scorecard.earnedMarks) ?? earnedFromSections;
  const totalMarks = finiteNumber(scorecard.totalMarks) ?? marksFromSections;
  const storedPercent = finiteNumber(scorecard.percentage);
  const percentage =
    totalMarks > 0
      ? Math.round((earnedMarks / totalMarks) * 10000) / 100
      : storedPercent ?? 0;
  return {
    ...scorecard,
    sections,
    earnedMarks,
    totalMarks,
    percentage,
    employabilityScore: finiteNumber(scorecard.employabilityScore) ?? percentage,
    technicalRating: finiteNumber(scorecard.technicalRating) ?? 0,
    communicationRating: finiteNumber(scorecard.communicationRating) ?? 0,
    strengths: Array.isArray(scorecard.strengths) ? scorecard.strengths : [],
    weaknesses: Array.isArray(scorecard.weaknesses) ? scorecard.weaknesses : [],
    recommendations: Array.isArray(scorecard.recommendations) ? scorecard.recommendations : [],
    placementReadiness: scorecard.placementReadiness || 'Needs work',
  };
}

export function parseElevateXScorecardFromAnswers(answers: unknown): PlacementScorecard | null {
  if (!answers || typeof answers !== 'object') return null;
  const obj = answers as Record<string, unknown>;

  if (
    (obj._type === ELEVATEX_SCORECARD_ANSWERS_TYPE || obj._type === EXAM_SCORECARD_ANSWERS_TYPE) &&
    obj.scorecard
  ) {
    const scorecard = obj.scorecard as PlacementScorecard;
    if (obj._type === EXAM_SCORECARD_ANSWERS_TYPE && !scorecard.reportKind) {
      return normalizePlacementScorecard({ ...scorecard, reportKind: 'exam' });
    }
    return normalizePlacementScorecard(scorecard);
  }

  const maybe = obj as PlacementScorecard;
  if (maybe.candidate && Array.isArray(maybe.sections)) {
    return normalizePlacementScorecard(maybe);
  }

  return null;
}

export function isElevateXAttemptMeta(testId?: string | null, testName?: string | null): boolean {
  return isElevateXTestId(testId) || isElevateXAttemptTitle(testName);
}
