import type { ProgrammingProblem } from '@/lib/coding/sample-problems';
import { customPaperForAttempt, type CustomPaperMeta } from '@/lib/exams/custom-open-paper';
import { TOPIC_PREFIX, resolveElevateXExamConfigForStudent } from '@/lib/placement/elevatex-exam-config';
import { openLinkPaperForAttempt } from '@/lib/placement/open-link-paper';
import type { Question } from '@/lib/types';

export type StoredOpenLinkPaper = {
  mcqs: Question[];
  programs: ProgrammingProblem[];
  durationSec: number;
  custom?: CustomPaperMeta;
  forAttempt: (attemptId: string) => { mcqs: Question[]; programs: ProgrammingProblem[] };
};

/** The paper an open-link exam actually used, including older papers with a different shape. */
export function storedOpenLinkPaper(topic: string | null | undefined): StoredOpenLinkPaper | null {
  const raw = topic?.trim() ?? '';
  if (!raw.startsWith(TOPIC_PREFIX) || !raw.includes('"open-link"')) return null;
  let stored: { paper?: string; mcqQuestions?: Question[]; programmingProblems?: ProgrammingProblem[]; durationSec?: number };
  try {
    stored = JSON.parse(raw.slice(TOPIC_PREFIX.length));
  } catch {
    return null;
  }
  if (stored?.paper !== 'open-link') return null;
  const config = resolveElevateXExamConfigForStudent('cse', raw);
  const oldMcqs = Array.isArray(stored.mcqQuestions) ? stored.mcqQuestions : [];
  const oldPrograms = Array.isArray(stored.programmingProblems) ? stored.programmingProblems : [];
  const older =
    !config.customPaper &&
    (oldMcqs.length > 0 || oldPrograms.length > 0) &&
    (oldMcqs.length !== config.mcqQuestions.length || oldPrograms.length !== config.programmingProblems.length);
  if (older) {
    const mcqs = oldMcqs.map((q) => ({
      ...q,
      options: q.options?.length ? q.options : [q.option_a, q.option_b, q.option_c, q.option_d].map((o) => String(o ?? '')),
    }));
    const programs = oldPrograms.map((p) => ({ ...p, testCases: Array.isArray(p.testCases) ? p.testCases : [] }));
    return { mcqs, programs, durationSec: stored.durationSec || config.examDurationSec, forAttempt: () => ({ mcqs, programs }) };
  }
  const mcqs = config.mcqQuestions;
  const programs = config.programmingProblems;
  return {
    mcqs,
    programs,
    durationSec: config.examDurationSec,
    custom: config.customPaper,
    forAttempt: (id) =>
      config.customPaper
        ? customPaperForAttempt(mcqs, programs, config.customPaper, id)
        : config.jumblePerStudent
          ? openLinkPaperForAttempt(mcqs, programs, id)
          : { mcqs, programs },
  };
}
