import type { ProgrammingProblem } from '@/lib/coding/sample-problems';
import type { CodingDeepAnalysis, CodingRubricReport } from '@/lib/exam-v2/coding-rubric';
import type { Question } from '@/lib/types';
import type { CodingLanguageId } from '@/lib/coding/languages';

export type PlacementSectionId =
  | 'technical'
  | 'speaking'
  | 'psychometric'
  | 'aptitude'
  | 'logic'
  | 'intelligence'
  | 'programming';

export type PlacementSectionKind = 'mcq' | 'speaking' | 'coding' | 'technical';

/** How the Technical section is delivered for this student. */
export type PlacementTechnicalFormat = 'mcq' | 'coding' | 'both';

export type PlacementSectionConfig = {
  id: PlacementSectionId;
  name: string;
  short: string;
  description: string;
  icon: string;
  kind: PlacementSectionKind;
  marks: number;
  durationSec: number;
  /** How many MCQs to draw when section is MCQ-based. */
  questionCount?: number;
  /** Optional negative marking (0 = none). */
  negativeMarking?: number;
};

export type PlacementDepartment = {
  id: string;
  name: string;
  /** Default technical delivery when the student does not override on the start screen. */
  defaultTechnicalFormat: PlacementTechnicalFormat;
  /** Used to bias technical questions. */
  technicalCategory:
    | 'cse'
    | 'ece'
    | 'cyber'
    | 'aiml'
    | 'mechanical'
    | 'civil'
    | 'generic';
};

export type SpeakingTaskId =
  | 'self-intro'
  | 'paragraph'
  | 'confidence'
  | 'summarise'
  | 'professional-tone';

export type SpeakingTask = {
  id: SpeakingTaskId;
  title: string;
  prompt: string;
  /** For reading-aloud tasks. */
  referenceText?: string;
  /** Max seconds per task. */
  recordSec: number;
  marks: number;
};

export type PlacementCandidate = {
  fullName: string;
  hallTicket: string;
  departmentId: string;
  collegeName?: string | null;
  email?: string | null;
  branch?: string | null;
  year?: string | null;
  examName?: string | null;
  startedAt: string;
  /** Seed for deterministic question selection. */
  scheduleId?: string;
  attemptId?: string;
  seed: string;
  /** Technical section mode chosen for this attempt (branch + admin default). */
  technicalFormat: PlacementTechnicalFormat;
  /** Admin-selected sections for this ElevateX attempt. */
  enabledSections?: PlacementSectionId[];
  /** Total marks for this paper (sum of enabled sections). */
  examTotalMarks?: number;
  /** Total duration in seconds for this paper. */
  examDurationSec?: number;
  /** Default language for the Programming section (admin). */
  programmingDefaultLanguage?: 'c' | 'python';
  /** Open-link paper scored with the technical-assessment mark scheme. */
  openLinkPaper?: boolean;
  /** Settings of an uploaded open-link paper. */
  customPaper?: import('@/lib/exams/custom-open-paper').CustomPaperMeta;
};

export type PlacementMcqAnswerMap = Record<string, string | null>;

export type PlacementSpeakingResponse = {
  taskId: SpeakingTaskId;
  /** Final transcript (Web Speech API or manual fallback). */
  transcript: string;
  /** Total spoken duration in seconds (recording length). */
  durationSec: number;
  /** Word count derived from transcript. */
  wordCount: number;
  /** Heuristic sub-scores 0..100. */
  fluency: number;
  clarity: number;
  grammar: number;
  contentMatch: number;
};

export type PlacementCodingSubmission = {
  problemId: string;
  language: CodingLanguageId;
  sourceCode: string;
  passedCases: number;
  totalCases: number;
  lastRunAt: string;
};

export type PlacementSectionState =
  | { kind: 'mcq'; questions: Question[]; answers: PlacementMcqAnswerMap; completed: boolean }
  | { kind: 'speaking'; responses: PlacementSpeakingResponse[]; completed: boolean }
  | {
      kind: 'coding';
      problems: ProgrammingProblem[];
      submissions: Record<string, PlacementCodingSubmission>;
      completed: boolean;
    }
  | {
      kind: 'technical';
      format: PlacementTechnicalFormat;
      mcq?: { questions: Question[]; answers: PlacementMcqAnswerMap };
      coding?: {
        problems: ProgrammingProblem[];
        submissions: Record<string, PlacementCodingSubmission>;
      };
      completed: boolean;
    };

export type PlacementSession = {
  version: 1;
  candidate: PlacementCandidate;
  sectionStates: Partial<Record<PlacementSectionId, PlacementSectionState>>;
  /** Ordered section ids for this attempt (admin-selected). */
  activeSectionIds: PlacementSectionId[];
  /** Uploaded programming bank snapshot for this attempt. */
  programmingProblemBank?: ProgrammingProblem[];
  /** Frozen MCQ paper for an open-link exam. */
  fixedMcqs?: Question[];
  /** Index in activeSectionIds that is currently active. */
  currentSectionIndex: number;
  /** Section-local time remaining (seconds). */
  sectionTimeLeftSec: number;
  /** Global exam time remaining (seconds). */
  globalTimeLeftSec: number;
  submitted: boolean;
  /** Set once submission began, so an interrupted delivery resumes with the same answers. */
  pendingSubmit?: 'manual' | 'timeout' | 'proctor';
  proctorSessionId?: string;
};

export type PlacementSectionScore = {
  sectionId: PlacementSectionId;
  name: string;
  marks: number;
  earned: number;
  percent: number;
  correct?: number;
  wrong?: number;
  skipped?: number;
  total?: number;
  /** For speaking section. */
  fluency?: number;
  clarity?: number;
  grammar?: number;
};

export type PlacementScorecard = {
  candidate: PlacementCandidate;
  startedAt: string;
  completedAt: string;
  totalElapsedSec: number;
  totalMarks: number;
  earnedMarks: number;
  percentage: number;
  employabilityScore: number;
  technicalRating: number;
  communicationRating: number;
  placementReadiness: 'Excellent' | 'Strong' | 'Developing' | 'Needs work';
  sections: PlacementSectionScore[];
  strengths: string[];
  weaknesses: string[];
  recommendations: string[];
  /** Exam Builder / generic exams use subject sections instead of ElevateX employability weights. */
  reportKind?: 'elevatex' | 'exam' | 'open-link';
  /** Per-problem marks for coding open-link / hard exams (shown under subject section). */
  problemResults?: Array<{
    position: number;
    title: string;
    earned: number;
    marks: number;
    percent: number;
    passedTests: number;
    totalTests: number;
    status: string;
    language?: string | null;
    sourceCode?: string | null;
    rubric?: CodingRubricReport | null;
    statement?: string;
    /** Code taken from the student's runs during the exam because the submission held none. */
    recovered?: boolean;
  }>;
  /** Open-link MCQ answers written by the student, saved with the report. */
  mcqReviews?: Array<{
    position: number;
    question: string;
    options: string[];
    studentAnswer: string | null;
    studentAnswerText: string | null;
    correctAnswer: string;
    correctAnswerText: string | null;
    earned: number;
    marks: number;
  }>;
  /** Nine-parameter coding deep analysis when the exam includes coding questions. */
  codingAnalysis?: CodingDeepAnalysis | null;
  /** True when coding was deferred at submit and full rubrics are still pending. */
  gradingPending?: boolean;
  openLinkMeta?: OpenLinkReportMeta;
};

export type OpenLinkReportMeta = {
  /** The browser never submitted, so the server closed the attempt with the autosaved answers. */
  closedByServer?: boolean;
  /** Individual MCQ answers were never stored for this attempt. */
  mcqAnswersMissing?: boolean;
  /** Programs were recovered from the run history. */
  recoveredCode?: boolean;
  /** The run history was searched for this attempt. */
  historyChecked?: boolean;
  /** Overall percentage recorded at the time, kept when no MCQ answers exist. */
  keptPercentage?: number;
  /** MCQ marks recorded at the time when the individual answers are missing. */
  keptMcqSection?: PlacementSectionScore;
};
