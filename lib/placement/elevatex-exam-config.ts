import type { Question } from '@/lib/types';
import type { ProgrammingProblem } from '@/lib/coding/sample-problems';
import type { CodingLanguageId } from '@/lib/coding/languages';
import {
  PLACEMENT_SECTIONS,
  computePlacementExamTotals,
  defaultElevateXEnabledSectionIds,
  getActivePlacementSections,
  technicalSectionSummary,
} from '@/lib/placement/config';
import type { PlacementSectionId, PlacementTechnicalFormat } from '@/lib/placement/types';
import {
  defaultElevateXTechnicalFormats,
  mergeElevateXTechnicalFormats,
  normalizeElevateXTechnicalFormats,
  resolveTechnicalFormatForDepartment,
  type ElevateXTechnicalFormatsMap,
} from '@/lib/placement/elevatex-technical-config';
import { placementDepartmentIdFromBranch } from '@/lib/placement/student-candidate';
import {
  OPEN_LINK_CODING_COUNT,
  OPEN_LINK_DURATION_MINUTES,
  OPEN_LINK_MCQ_COUNT,
  OPEN_LINK_TOTAL_MARKS,
  buildOpenLinkMcqs,
  openLinkCodingProblems,
} from '@/lib/placement/open-link-paper';
import {
  customPaperLabel,
  customPaperTotalMarks,
  readCustomPaperMeta,
  type CustomPaperMeta,
} from '@/lib/exams/custom-open-paper';

export const TOPIC_PREFIX = 'elevatex_cfg:';
export const PROGRAMMING_SECTION_PROBLEM_COUNT = 3;

export type ElevateXProgrammingLanguage = Extract<CodingLanguageId, 'c' | 'python'>;

export type ElevateXExamConfig = {
  technicalFormats: ElevateXTechnicalFormatsMap;
  enabledSections: PlacementSectionId[];
  programmingProblems: ProgrammingProblem[];
  programmingDefaultLanguage: ElevateXProgrammingLanguage;
  /** Open-link papers freeze the MCQ set and timing for every guest. */
  paper?: 'open-link';
  mcqQuestions?: Question[];
  durationSec?: number;
  programmingProblemCount?: number;
  paperSeed?: string;
  /** Each student gets the built-in open-link paper in their own order. Absent on older exams. */
  jumblePerStudent?: boolean;
  /** Set when an admin uploaded the open-link paper. The stored questions are then used as they are. */
  customPaper?: CustomPaperMeta;
};

export function defaultElevateXExamConfig(): ElevateXExamConfig {
  return {
    technicalFormats: defaultElevateXTechnicalFormats(),
    enabledSections: defaultElevateXEnabledSectionIds(),
    programmingProblems: [],
    programmingDefaultLanguage: 'c',
  };
}

export function serializeElevateXExamConfig(config: ElevateXExamConfig): string {
  return `${TOPIC_PREFIX}${JSON.stringify({
    technicalFormats: config.technicalFormats,
    enabledSections: config.enabledSections,
    programmingProblems: config.programmingProblems,
    programmingDefaultLanguage: config.programmingDefaultLanguage,
    paper: config.paper,
    mcqQuestions: config.mcqQuestions,
    durationSec: config.durationSec,
    programmingProblemCount: config.programmingProblemCount,
    paperSeed: config.paperSeed,
    jumblePerStudent: config.jumblePerStudent,
    customPaper: config.customPaper,
  })}`;
}

/** @deprecated Use serializeElevateXExamConfig */
export function serializeElevateXTechnicalConfig(
  formats: ElevateXTechnicalFormatsMap,
): string {
  return serializeElevateXExamConfig({
    ...defaultElevateXExamConfig(),
    technicalFormats: formats,
  });
}

export function parseElevateXExamConfig(
  topic: string | null | undefined,
): ElevateXExamConfig | null {
  const raw = topic?.trim() ?? '';
  if (!raw.startsWith(TOPIC_PREFIX)) return null;
  try {
    const parsed = JSON.parse(raw.slice(TOPIC_PREFIX.length)) as Partial<ElevateXExamConfig> & {
      technicalFormats?: ElevateXTechnicalFormatsMap;
    };
    if (!parsed.technicalFormats || typeof parsed.technicalFormats !== 'object') return null;
    return mergeElevateXExamConfig({
      technicalFormats: parsed.technicalFormats,
      enabledSections: Array.isArray(parsed.enabledSections)
        ? (parsed.enabledSections as PlacementSectionId[])
        : undefined,
      programmingProblems: Array.isArray(parsed.programmingProblems)
        ? (parsed.programmingProblems as ProgrammingProblem[])
        : undefined,
      programmingDefaultLanguage:
        parsed.programmingDefaultLanguage === 'python' ? 'python' : 'c',
      paper: parsed.paper === 'open-link' ? 'open-link' : undefined,
      mcqQuestions: Array.isArray(parsed.mcqQuestions) ? (parsed.mcqQuestions as Question[]) : undefined,
      durationSec: typeof parsed.durationSec === 'number' ? parsed.durationSec : undefined,
      programmingProblemCount:
        typeof parsed.programmingProblemCount === 'number' ? parsed.programmingProblemCount : undefined,
      paperSeed: typeof parsed.paperSeed === 'string' ? parsed.paperSeed : undefined,
      jumblePerStudent: parsed.jumblePerStudent === true,
      customPaper: parsed.customPaper,
    });
  } catch {
    return null;
  }
}

/** @deprecated Use parseElevateXExamConfig */
export function parseElevateXTechnicalConfig(
  topic: string | null | undefined,
): ElevateXTechnicalFormatsMap | null {
  return parseElevateXExamConfig(topic)?.technicalFormats ?? null;
}

export function mergeElevateXExamConfig(
  stored: Partial<ElevateXExamConfig> | null | undefined,
): ElevateXExamConfig {
  const defaults = defaultElevateXExamConfig();
  if (stored?.paper === 'open-link' && stored.customPaper) {
    const mcqQuestions = stored.mcqQuestions ?? [];
    const programmingProblems = stored.programmingProblems ?? [];
    const customPaper = readCustomPaperMeta(stored.customPaper, mcqQuestions, programmingProblems);
    if (customPaper && (mcqQuestions.length || programmingProblems.length)) {
      return {
        technicalFormats: mergeElevateXTechnicalFormats(stored.technicalFormats),
        enabledSections: [
          ...(mcqQuestions.length ? (['technical'] as const) : []),
          ...(programmingProblems.length ? (['programming'] as const) : []),
        ],
        programmingProblems,
        programmingDefaultLanguage: customPaper.languages.includes('c') ? 'c' : 'python',
        paper: 'open-link',
        mcqQuestions,
        durationSec: stored.durationSec && stored.durationSec > 0 ? stored.durationSec : OPEN_LINK_DURATION_MINUTES * 60,
        programmingProblemCount: programmingProblems.length,
        paperSeed: stored.paperSeed,
        customPaper,
      };
    }
  }
  const enabledRaw = stored?.enabledSections ?? defaults.enabledSections;
  const enabledSet = new Set(
    enabledRaw.filter((id) => PLACEMENT_SECTIONS.some((s) => s.id === id)),
  );
  const enabledSections =
    enabledSet.size > 0
      ? PLACEMENT_SECTIONS.filter((s) => enabledSet.has(s.id)).map((s) => s.id)
      : defaults.enabledSections;

  if (
    stored?.paper !== 'open-link' &&
    enabledSections.includes('programming') &&
    !(stored?.programmingProblems?.length ?? 0)
  ) {
    const withoutProgramming = enabledSections.filter((id) => id !== 'programming');
    return mergeElevateXExamConfig({
      ...stored,
      enabledSections: withoutProgramming.length ? withoutProgramming : defaults.enabledSections,
    });
  }

  return {
    technicalFormats: mergeElevateXTechnicalFormats(stored?.technicalFormats),
    enabledSections,
    programmingProblems: stored?.programmingProblems ?? [],
    programmingDefaultLanguage:
      stored?.programmingDefaultLanguage === 'python' ? 'python' : 'c',
    paper: stored?.paper === 'open-link' ? 'open-link' : undefined,
    mcqQuestions: stored?.paper === 'open-link' ? stored.mcqQuestions ?? [] : undefined,
    durationSec: stored?.paper === 'open-link' ? OPEN_LINK_DURATION_MINUTES * 60 : stored?.durationSec,
    programmingProblemCount: stored?.paper === 'open-link' ? OPEN_LINK_CODING_COUNT : stored?.programmingProblemCount,
    paperSeed: stored?.paperSeed,
    ...(stored?.paper === 'open-link'
      ? {
          ...(stored.jumblePerStudent ? { jumblePerStudent: true } : {}),
          mcqQuestions:
            stored.mcqQuestions?.length === OPEN_LINK_MCQ_COUNT
              ? stored.mcqQuestions
              : buildOpenLinkMcqs(stored.paperSeed || 'open-link'),
          programmingProblems:
            stored.programmingProblems?.length === OPEN_LINK_CODING_COUNT &&
            stored.programmingProblems.every((problem) => typeof problem.marks === 'number')
              ? stored.programmingProblems
              : openLinkCodingProblems(stored.paperSeed || 'open-link'),
        }
      : {}),
  };
}

export function isElevateXConfigTopic(topic: string | null | undefined): boolean {
  return (topic?.trim() ?? '').startsWith(TOPIC_PREFIX);
}

/** Human-readable exam summary for students — never expose raw `elevatex_cfg:{...}` JSON. */
export function studentFacingExamTopicLabel(
  topic: string | null | undefined,
  departmentBranch?: string | null,
): string | null {
  const raw = topic?.trim();
  if (!raw) return null;
  if (!raw.startsWith(TOPIC_PREFIX)) return raw;

  const config = mergeElevateXExamConfig(parseElevateXExamConfig(raw));
  if (config.customPaper) return customPaperLabel(config.customPaper, config.durationSec ?? 0);
  if (config.paper === 'open-link') {
    return 'Section A: 25 MCQs × 2 marks · Section B: 8 programs · 150 marks · 90 min';
  }
  const deptId = departmentBranch ? placementDepartmentIdFromBranch(departmentBranch) : null;
  const parts: string[] = [];

  for (const section of getActivePlacementSections(config.enabledSections)) {
    if (section.id === 'technical') {
      const format: PlacementTechnicalFormat = deptId
        ? resolveTechnicalFormatForDepartment(deptId, config.technicalFormats)
        : 'mcq';
      parts.push(`Technical: ${technicalSectionSummary(format)}`);
    } else if (section.id === 'programming') {
      const count = Math.min(config.programmingProblems.length, PROGRAMMING_SECTION_PROBLEM_COUNT);
      const language = config.programmingDefaultLanguage === 'python' ? 'Python' : 'C';
      parts.push(
        count > 0
          ? `${count} ${language} coding problem${count === 1 ? '' : 's'}`
          : section.short,
      );
    } else {
      parts.push(section.short);
    }
  }

  return parts.length > 0 ? parts.join(' · ') : 'ElevateX examination';
}

export function sanitizeStudentExamTopic(
  topic: string | null | undefined,
  departmentBranch?: string | null,
): string | null {
  if (!topic?.trim()) return null;
  if (!isElevateXConfigTopic(topic)) return topic.trim();
  return studentFacingExamTopicLabel(topic, departmentBranch);
}

/** Strip internal ElevateX config blobs from any student-visible text field. */
export function sanitizeStudentFacingText(
  value: string | null | undefined,
  departmentBranch?: string | null,
): string | null {
  if (!value?.trim()) return null;
  if (isElevateXConfigTopic(value)) {
    return studentFacingExamTopicLabel(value, departmentBranch);
  }
  return value.trim();
}

/** Prefer a real faculty description; never surface raw `elevatex_cfg:{...}` JSON. */
export function resolveStudentExamDescription(
  description: string | null | undefined,
  topic: string | null | undefined,
  departmentBranch?: string | null,
): string {
  let cleanDescription = sanitizeStudentFacingText(description, departmentBranch);
  // The builder's generated label carries a slot key; show the real paper instead.
  if (cleanDescription && /·\s*slot-\w+\s*$/i.test(cleanDescription)) {
    if (isElevateXConfigTopic(topic)) cleanDescription = null;
    else cleanDescription = cleanDescription.replace(/\s*·\s*slot-\w+\s*$/i, '');
  }
  if (cleanDescription) return cleanDescription;

  return (
    studentFacingExamTopicLabel(topic, departmentBranch) ||
    'Faculty department examination.'
  );
}

export function resolveElevateXExamConfigForStudent(
  departmentId: string,
  topic: string | null | undefined,
): {
  technicalFormat: PlacementTechnicalFormat;
  enabledSections: PlacementSectionId[];
  activeSections: ReturnType<typeof getActivePlacementSections>;
  examTotalMarks: number;
  examDurationSec: number;
  programmingProblems: ProgrammingProblem[];
  programmingDefaultLanguage: ElevateXProgrammingLanguage;
  paper?: 'open-link';
  mcqQuestions: Question[];
  programmingProblemCount: number;
  jumblePerStudent?: boolean;
  customPaper?: CustomPaperMeta;
} {
  const config = mergeElevateXExamConfig(parseElevateXExamConfig(topic));
  const activeSections = getActivePlacementSections(config.enabledSections);
  if (config.customPaper) {
    return {
      technicalFormat: 'mcq',
      enabledSections: config.enabledSections,
      activeSections,
      examTotalMarks: customPaperTotalMarks(config.customPaper),
      examDurationSec: config.durationSec ?? OPEN_LINK_DURATION_MINUTES * 60,
      programmingProblems: config.programmingProblems,
      programmingDefaultLanguage: config.programmingDefaultLanguage,
      paper: 'open-link',
      mcqQuestions: config.mcqQuestions ?? [],
      programmingProblemCount: config.programmingProblems.length,
      customPaper: config.customPaper,
    };
  }
  const totals = computePlacementExamTotals(activeSections);
  const openLink = config.paper === 'open-link';
  const problemCount = openLink
    ? Math.min(config.programmingProblems.length, config.programmingProblemCount ?? config.programmingProblems.length)
    : Math.min(config.programmingProblems.length, PROGRAMMING_SECTION_PROBLEM_COUNT);
  return {
    technicalFormat: openLink
      ? 'mcq'
      : resolveTechnicalFormatForDepartment(departmentId, config.technicalFormats),
    enabledSections: config.enabledSections,
    activeSections,
    examTotalMarks: openLink ? OPEN_LINK_TOTAL_MARKS : totals.totalMarks,
    examDurationSec: openLink ? OPEN_LINK_DURATION_MINUTES * 60 : totals.totalSec,
    programmingProblems: config.programmingProblems.slice(0, problemCount || config.programmingProblems.length),
    programmingDefaultLanguage: config.programmingDefaultLanguage,
    paper: config.paper,
    mcqQuestions: openLink ? config.mcqQuestions ?? [] : [],
    programmingProblemCount: problemCount,
    ...(openLink && config.jumblePerStudent ? { jumblePerStudent: true } : {}),
  };
}

export { normalizeElevateXTechnicalFormats, mergeElevateXTechnicalFormats };
