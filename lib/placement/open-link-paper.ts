import type { Question } from '@/lib/types';
import { generateAptitudeQuestions } from '@/lib/competitive-exam/generators';
import { forkRng } from '@/lib/competitive-exam/seed-rng';
import { cLanguageMcqBank } from '@/lib/placement/c-language-mcq-bank';
import { placementIntelligenceBank } from '@/lib/placement/intelligence-bank';
import { placementLogicBank } from '@/lib/placement/logic-bank';
import { OPEN_LINK_CODING_PROBLEMS } from '@/lib/placement/open-link-coding';
import type { ProgrammingProblem } from '@/lib/coding/sample-problems';

export const OPEN_LINK_MCQ_COUNT = 50;
export const OPEN_LINK_CODING_COUNT = 5;
export const OPEN_LINK_DURATION_MINUTES = 90;
export const OPEN_LINK_LANGUAGES = ['c', 'python', 'java', 'javascript'] as const;

const RANK = { easy: 0, medium: 1, hard: 2 } as const;

function withDifficulty(questions: Question[], fallback: Question['difficulty']): Question[] {
  return questions.map((q, i) => ({
    ...q,
    difficulty: q.difficulty ?? (i < questions.length / 3 ? 'easy' : i < (questions.length * 2) / 3 ? 'medium' : fallback),
  }));
}

function takeSpread(pool: Question[], count: number): Question[] {
  const buckets: Record<Question['difficulty'], Question[]> = { easy: [], medium: [], hard: [] };
  for (const q of pool) buckets[q.difficulty ?? 'medium'].push(q);
  const picked: Question[] = [];
  const order: Question['difficulty'][] = ['easy', 'medium', 'hard'];
  while (picked.length < count && order.some((d) => buckets[d].length)) {
    for (const d of order) {
      const next = buckets[d].shift();
      if (next) picked.push(next);
      if (picked.length === count) break;
    }
  }
  return picked;
}

/** Same 50 MCQs for every student on this exam, ordered basic to advanced. */
export function buildOpenLinkMcqs(seed: string): Question[] {
  const aptitude = generateAptitudeQuestions(forkRng(seed, 'open-aptitude'), 40, `open-${seed.slice(0, 8)}`);
  const pool = [
    ...cLanguageMcqBank(),
    ...withDifficulty(placementLogicBank(), 'medium'),
    ...withDifficulty(placementIntelligenceBank(), 'hard'),
    ...aptitude,
  ];
  const seen = new Set<string>();
  const unique = pool.filter((q) => {
    const key = q.question_text.trim().toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const picked = takeSpread(unique, OPEN_LINK_MCQ_COUNT);
  picked.sort((a, b) => RANK[a.difficulty] - RANK[b.difficulty]);
  // Present the paper from basic to advanced even when a source bank is mostly one level.
  return picked.map((q, i) => ({
    ...q,
    id: `open-mcq-${i + 1}`,
    difficulty: i < 20 ? 'easy' : i < 40 ? 'medium' : 'hard',
  }));
}

export function openLinkCodingProblems(): ProgrammingProblem[] {
  return OPEN_LINK_CODING_PROBLEMS.slice(0, OPEN_LINK_CODING_COUNT);
}
