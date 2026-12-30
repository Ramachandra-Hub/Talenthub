import type { PlacementScorecard } from '@/lib/placement/types';

export function isOpenLinkScorecard(scorecard: PlacementScorecard | null | undefined): boolean {
  return Boolean(scorecard && (scorecard.reportKind === 'open-link' || scorecard.candidate.openLinkPaper));
}
