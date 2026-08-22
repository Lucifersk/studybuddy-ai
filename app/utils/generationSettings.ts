import type { Difficulty, ExamType, GenerationRequestSettings, GenerationSettings, StudyMode, SubjectChoice } from "../types";

export const FLASHCARD_COUNTS = [5, 10, 15, 20] as const;
export const LARGE_PDF_FLASHCARD_COUNTS = [5, 10, 15, 20, 30, 40] as const;
export const QUIZ_COUNTS = [5, 10, 15, 20] as const;
export const LARGE_PDF_QUIZ_COUNTS = [5, 10, 15, 20, 25, 30] as const;

export const DIFFICULTIES: Array<{ value: Difficulty; label: string }> = [
  { value: "easy", label: "Easy" },
  { value: "medium", label: "Medium" },
  { value: "hard", label: "Hard" },
];

export const SUBJECTS: Array<{ value: SubjectChoice; label: string }> = [
  { value: "auto", label: "Auto-detect" },
  { value: "biology", label: "Biology" },
  { value: "chemistry", label: "Chemistry" },
  { value: "physics", label: "Physics" },
  { value: "mathematics", label: "Mathematics" },
  { value: "computer-science", label: "Computer Science" },
  { value: "history", label: "History" },
  { value: "geography", label: "Geography" },
  { value: "business", label: "Business" },
  { value: "economics", label: "Economics" },
  { value: "psychology", label: "Psychology" },
  { value: "other", label: "Other" },
];

export const EXAM_TYPES: Array<{ value: ExamType; label: string }> = [
  { value: "general-revision", label: "General Revision" },
  { value: "school-exam", label: "School Exam" },
  { value: "university-exam", label: "University Exam" },
  { value: "competitive-exam", label: "Competitive Exam" },
  { value: "interview-preparation", label: "Interview Preparation" },
  { value: "certification-exam", label: "Certification Exam" },
];

const DIFFICULTY_VALUES = new Set(DIFFICULTIES.map((item) => item.value));
const SUBJECT_VALUES = new Set(SUBJECTS.map((item) => item.value));
const EXAM_TYPE_VALUES = new Set(EXAM_TYPES.map((item) => item.value));
const SAFE_CUSTOM_SUBJECT = /^[\p{L}\p{N} .&()+\-/]+$/u;

export const DEFAULT_GENERATION_SETTINGS: GenerationSettings = {
  difficulty: "medium",
  subject: "auto",
  customSubject: "",
  examType: "general-revision",
  flashcardCount: 10,
  quizQuestionCount: 10,
};

export function createDefaultGenerationSettings(): GenerationSettings {
  return { ...DEFAULT_GENERATION_SETTINGS };
}

export function generationSettingsError(settings: GenerationSettings): string {
  if (settings.subject !== "other") return "";
  const subject = settings.customSubject.trim();
  if (!subject) return "Add a custom subject before generating.";
  if (subject.length > 60) return "Custom subject must be 60 characters or fewer.";
  if (!SAFE_CUSTOM_SUBJECT.test(subject)) return "Use letters, numbers, spaces, and common punctuation in the subject name.";
  return "";
}

export function requestSettingsForMode(settings: GenerationSettings, mode: StudyMode): GenerationRequestSettings {
  return {
    difficulty: settings.difficulty,
    subject: settings.subject,
    customSubject: settings.subject === "other" ? settings.customSubject.trim() : undefined,
    examType: settings.examType,
    count: mode === "flashcards" ? settings.flashcardCount : settings.quizQuestionCount,
  };
}

export function parseStoredGenerationSettings(value: unknown): GenerationSettings | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const candidate: GenerationSettings = {
    difficulty: row.difficulty as Difficulty,
    subject: row.subject as SubjectChoice,
    customSubject: typeof row.customSubject === "string" ? row.customSubject.trim() : "",
    examType: row.examType as ExamType,
    flashcardCount: row.flashcardCount as number,
    quizQuestionCount: row.quizQuestionCount as number,
  };
  if (!DIFFICULTY_VALUES.has(candidate.difficulty) || !SUBJECT_VALUES.has(candidate.subject) || !EXAM_TYPE_VALUES.has(candidate.examType)) return null;
  if (!LARGE_PDF_FLASHCARD_COUNTS.includes(candidate.flashcardCount as (typeof LARGE_PDF_FLASHCARD_COUNTS)[number])) return null;
  if (!LARGE_PDF_QUIZ_COUNTS.includes(candidate.quizQuestionCount as (typeof LARGE_PDF_QUIZ_COUNTS)[number])) return null;
  if (candidate.subject !== "other") candidate.customSubject = "";
  if (generationSettingsError(candidate)) return null;
  return candidate;
}

export function distributeGenerationCount(total: number, chunkCount: number): number[] {
  if (!Number.isInteger(total) || total < 1 || !Number.isInteger(chunkCount) || chunkCount < 1) return [];
  const counts = Array.from({ length: chunkCount }, () => 0);
  if (total >= chunkCount) {
    const base = Math.floor(total / chunkCount);
    const remainder = total % chunkCount;
    counts.fill(base);
    for (let index = 0; index < remainder; index += 1) counts[index] += 1;
    return counts;
  }
  if (total === 1) {
    counts[Math.floor((chunkCount - 1) / 2)] = 1;
    return counts;
  }
  for (let item = 0; item < total; item += 1) {
    counts[Math.round(item * (chunkCount - 1) / (total - 1))] = 1;
  }
  return counts;
}

export function labelForDifficulty(value: Difficulty) {
  return DIFFICULTIES.find((item) => item.value === value)?.label || value;
}

export function labelForSubject(settings: Pick<GenerationSettings, "subject" | "customSubject">) {
  return settings.subject === "other"
    ? settings.customSubject.trim()
    : SUBJECTS.find((item) => item.value === settings.subject)?.label || settings.subject;
}

export function labelForExamType(value: ExamType) {
  return EXAM_TYPES.find((item) => item.value === value)?.label || value;
}
