import { answersMatchMcq } from '@/lib/practice-mappers';
import type { Question } from '@/lib/types';
import type { ProgrammingProblem } from '@/lib/coding/sample-problems';
import {
  buildCodingDeepAnalysis,
  computeCodingRubric,
  emptyCodingRubricReport,
  type CodingRubricReport,
} from '@/lib/exam-v2/coding-rubric';
import {
  OPEN_LINK_MCQ_MARKS,
  OPEN_LINK_SECTION_A_MARKS,
  OPEN_LINK_SECTION_B_MARKS,
  OPEN_LINK_TOTAL_MARKS,
  openLinkProblemMarks,
} from '@/lib/placement/open-link-paper';
import { customSectionName, type CustomPaperMeta } from '@/lib/exams/custom-open-paper';
import type {
  PlacementCandidate,
  PlacementCodingSubmission,
  PlacementMcqAnswerMap,
  PlacementScorecard,
  PlacementSession,
} from '@/lib/placement/types';

function roundTo(n: number, decimals = 2): number {
  const f = 10 ** decimals;
  return Math.round(n * f) / f;
}

function readinessLabel(percent: number): PlacementScorecard['placementReadiness'] {
  if (percent >= 80) return 'Excellent';
  if (percent >= 65) return 'Strong';
  if (percent >= 45) return 'Developing';
  return 'Needs work';
}

export function isOpenLinkSession(session: PlacementSession): boolean {
  return Boolean(session.candidate.openLinkPaper || session.fixedMcqs?.length);
}

export function scoreOpenLinkMcqs(questions: Question[], answers: PlacementMcqAnswerMap, custom?: CustomPaperMeta) {
  const perQuestion = custom?.mcqMarks ?? OPEN_LINK_MCQ_MARKS;
  let correct = 0;
  let wrong = 0;
  let skipped = 0;
  for (const q of questions) {
    const ua = answers[q.id];
    if (ua == null || ua === '') {
      skipped += 1;
      continue;
    }
    if (answersMatchMcq(ua, q.correct_answer)) correct += 1;
    else wrong += 1;
  }
  const earned = roundTo(correct * perQuestion, 2);
  const marks = custom ? questions.length * perQuestion : questions.length * perQuestion || OPEN_LINK_SECTION_A_MARKS;
  return {
    correct,
    wrong,
    skipped,
    earned,
    marks,
    percent: marks > 0 ? roundTo((earned / marks) * 100, 2) : 0,
  };
}

export type OpenLinkCodingGradeMeta = {
  compileOk: boolean;
  hadCompileError: boolean;
  hadRuntimeError: boolean;
  maxRuntimeMs?: number;
};

/** Same nine-parameter coding evaluation used by the other coding reports, scaled to the program marks. */
export function scoreOpenLinkCoding(
  problems: ProgrammingProblem[],
  submissions: Record<string, PlacementCodingSubmission>,
  gradeMeta: Record<string, OpenLinkCodingGradeMeta> = {},
  custom?: CustomPaperMeta,
  pending = false,
) {
  const byTests = custom?.codingScoring === 'tests';
  const problemResults: NonNullable<PlacementScorecard['problemResults']> = [];
  const rubricRows: Array<{ questionId: string; title: string; rubric: CodingRubricReport }> = [];
  let earned = 0;
  let solved = 0;
  problems.forEach((problem, index) => {
    const marks = openLinkProblemMarks(problem);
    const row = submissions[problem.id];
    const totalTests = row?.totalCases || problem.testCases.length;
    const passedTests = row ? Math.max(0, Math.min(row.passedCases, totalTests)) : 0;
    const sourceCode = row?.sourceCode?.trim() ?? '';
    const meta = gradeMeta[problem.id];
    const full = Boolean(sourceCode && totalTests > 0 && passedTests === totalTests);
    // No code, or code not yet run, has nothing to evaluate.
    const rubric = !sourceCode || pending ? emptyCodingRubricReport() : computeCodingRubric({
      passed: passedTests,
      total: Math.max(totalTests, 1),
      compileOk: meta?.compileOk ?? Boolean(sourceCode && passedTests > 0),
      sourceCode,
      hadCompileError: meta?.hadCompileError ?? false,
      hadRuntimeError: meta?.hadRuntimeError ?? Boolean(sourceCode && passedTests < totalTests),
      maxRuntimeMs: meta?.maxRuntimeMs,
    });
    const share = byTests ? (totalTests > 0 ? passedTests / totalTests : 0) : rubric.totalEarned / 100;
    const problemEarned = sourceCode && !pending ? roundTo(share * marks, 2) : 0;
    if (full) solved += 1;
    earned += problemEarned;
    if (!byTests && sourceCode && !pending) rubricRows.push({ questionId: problem.id, title: problem.title, rubric });
    problemResults.push({
      position: index + 1,
      title: problem.title,
      earned: problemEarned,
      marks,
      percent: marks > 0 ? roundTo((problemEarned / marks) * 100, 2) : 0,
      passedTests,
      totalTests,
      status: !sourceCode ? 'skipped' : pending ? 'grading pending' : full ? 'passed' : 'incomplete',
      language: sourceCode ? row?.language ?? null : null,
      ...(problem.statement ? { statement: problem.statement } : {}),
      sourceCode: sourceCode || null,
      rubric: byTests ? null : rubric,
    });
  });
  const sum = problems.reduce((total, problem) => total + openLinkProblemMarks(problem), 0);
  const marks = custom ? sum : sum || OPEN_LINK_SECTION_B_MARKS;
  return {
    earned: roundTo(earned, 2),
    marks,
    solved,
    totalProblems: problems.length,
    percent: marks > 0 ? roundTo((earned / marks) * 100, 2) : 0,
    problemResults,
    codingAnalysis: buildCodingDeepAnalysis(rubricRows),
  };
}

export function buildOpenLinkScorecard(input: {
  candidate: PlacementCandidate;
  questions: Question[];
  answers: PlacementMcqAnswerMap;
  problems: ProgrammingProblem[];
  submissions: Record<string, PlacementCodingSubmission>;
  gradeMeta?: Record<string, OpenLinkCodingGradeMeta>;
  startedAt: string;
  completedAt?: string;
  custom?: CustomPaperMeta;
  /** Code is saved but its test cases have not run yet. */
  gradingPending?: boolean;
}): PlacementScorecard {
  const completedAt = input.completedAt ?? new Date().toISOString();
  const custom = input.custom;
  const perQuestion = custom?.mcqMarks ?? OPEN_LINK_MCQ_MARKS;
  const mcq = scoreOpenLinkMcqs(input.questions, input.answers, custom);
  const coding = scoreOpenLinkCoding(input.problems, input.submissions, input.gradeMeta, custom, input.gradingPending);
  const mcqReviews = input.questions.map((question, index) => {
    const letters = ['A', 'B', 'C', 'D'] as const;
    const options = (question.options ?? []).map(String);
    const studentAnswer = input.answers[question.id] ? String(input.answers[question.id]).trim().toUpperCase().charAt(0) : null;
    const correctAnswer = String(question.correct_answer ?? '').trim().toUpperCase().charAt(0);
    const studentIdx = letters.indexOf((studentAnswer ?? '') as (typeof letters)[number]);
    const correctIdx = letters.indexOf(correctAnswer as (typeof letters)[number]);
    const correct = Boolean(studentAnswer && answersMatchMcq(studentAnswer, question.correct_answer));
    return {
      position: index + 1,
      question: question.question_text,
      options,
      studentAnswer,
      studentAnswerText: studentIdx >= 0 ? options[studentIdx] ?? null : null,
      correctAnswer,
      correctAnswerText: correctIdx >= 0 ? options[correctIdx] ?? null : null,
      earned: correct ? perQuestion : 0,
      marks: perQuestion,
    };
  });
  const earnedMarks = roundTo(mcq.earned + coding.earned, 2);
  const totalMarks = mcq.marks + coding.marks || OPEN_LINK_TOTAL_MARKS;
  const percentage = totalMarks > 0 ? roundTo((earnedMarks / totalMarks) * 100, 2) : 0;
  const technicalRating = percentage;
  const card: PlacementScorecard = {
    candidate: { ...input.candidate, openLinkPaper: true, examTotalMarks: totalMarks },
    startedAt: input.startedAt,
    completedAt,
    totalElapsedSec: Math.max(
      0,
      Math.round((new Date(completedAt).getTime() - new Date(input.startedAt).getTime()) / 1000),
    ),
    totalMarks,
    earnedMarks,
    percentage,
    employabilityScore: percentage,
    technicalRating,
    communicationRating: 0,
    placementReadiness: readinessLabel(percentage),
    reportKind: 'open-link',
    sections: [
      {
        sectionId: 'technical',
        name: 'Section A · Multiple-choice questions',
        marks: mcq.marks,
        earned: mcq.earned,
        percent: mcq.percent,
        correct: mcq.correct,
        wrong: mcq.wrong,
        skipped: mcq.skipped,
        total: input.questions.length,
      },
      {
        sectionId: 'programming',
        name: 'Section B · Programming',
        marks: coding.marks,
        earned: coding.earned,
        percent: coding.percent,
        correct: coding.solved,
        wrong: Math.max(0, coding.totalProblems - coding.solved),
        skipped: coding.problemResults.filter((row) => row.status === 'skipped').length,
        total: coding.totalProblems,
      },
    ],
    problemResults: coding.problemResults,
    mcqReviews,
    codingAnalysis: coding.codingAnalysis,
    strengths: [],
    weaknesses: [],
    recommendations: [],
    ...(input.gradingPending ? { gradingPending: true } : {}),
  };
  if (!custom) return card;
  return {
    ...card,
    candidate: { ...card.candidate, customPaper: custom },
    sections: card.sections
      .filter((section) => (section.total ?? 0) > 0)
      .map((section) => ({
        ...section,
        name: customSectionName(section.sectionId === 'technical' ? 'mcq' : 'coding', custom),
      })),
  };
}

export function scoreOpenLinkSession(session: PlacementSession, generatedAt?: string): PlacementScorecard {
  const technical = session.sectionStates.technical;
  const programming = session.sectionStates.programming;
  const questions =
    technical?.kind === 'technical'
      ? technical.mcq?.questions ?? session.fixedMcqs ?? []
      : session.fixedMcqs ?? [];
  const answers = technical?.kind === 'technical' ? technical.mcq?.answers ?? {} : {};
  const problems =
    programming?.kind === 'coding'
      ? programming.problems
      : session.programmingProblemBank ?? [];
  const submissions = programming?.kind === 'coding' ? programming.submissions : {};
  return buildOpenLinkScorecard({
    candidate: session.candidate,
    questions,
    answers,
    problems,
    submissions,
    startedAt: session.candidate.startedAt,
    completedAt: generatedAt,
    custom: session.candidate.customPaper,
  });
}
