export type PlanType = "guest" | "free" | "pro";

export type PlanLimits = {
  aiGenerationsPerDay: number;
  transcriptionsPerDay: number;
  transcriptionMinutesPerMonth: number;
  maxLectureMinutes: number;
  lectureChatMessagesPerDay: number;
  maxPdfBytes: number;
  maxPdfPages: number;
  maxOcrPagesPerPdf: number;
  adaptiveSessionsPerDay: number;
};

export type PlanFeatures = {
  manualNotes: true;
  pdfUpload: true;
  flashcards: true;
  quizzes: true;
  lectureRecording: true;
  askBuddy: true;
  adaptivePractice: true;
  saveContent: boolean;
  persistentHistory: boolean;
  spacedRepetition: boolean;
  export: boolean;
  mistakeNotebook: boolean;
  analytics: "session" | "basic" | "advanced";
  studyPlan: "preview" | "basic" | "personalized";
};

const MB = 1024 * 1024;
const LOCAL_DEVELOPMENT_TESTING = process.env.NODE_ENV === "development";
const developmentGenerationLimit = LOCAL_DEVELOPMENT_TESTING ? 1_000 : null;
const transcriptionTestLimits = LOCAL_DEVELOPMENT_TESTING
  ? { transcriptionsPerDay: 1_000, transcriptionMinutesPerMonth: 100_000, maxLectureMinutes: 90 }
  : null;

/** Product allowances shared by server checks and plan-aware UI. */
export const PLAN_LIMITS: Record<PlanType, PlanLimits> = {
  guest: { aiGenerationsPerDay: developmentGenerationLimit ?? 3, transcriptionsPerDay: transcriptionTestLimits?.transcriptionsPerDay ?? 1, transcriptionMinutesPerMonth: transcriptionTestLimits?.transcriptionMinutesPerMonth ?? 15, maxLectureMinutes: transcriptionTestLimits?.maxLectureMinutes ?? 15, lectureChatMessagesPerDay: 5, maxPdfBytes: 5 * MB, maxPdfPages: 30, maxOcrPagesPerPdf: 10, adaptiveSessionsPerDay: 1 },
  free: { aiGenerationsPerDay: developmentGenerationLimit ?? 10, transcriptionsPerDay: transcriptionTestLimits?.transcriptionsPerDay ?? 3, transcriptionMinutesPerMonth: transcriptionTestLimits?.transcriptionMinutesPerMonth ?? 120, maxLectureMinutes: transcriptionTestLimits?.maxLectureMinutes ?? 30, lectureChatMessagesPerDay: 20, maxPdfBytes: 15 * MB, maxPdfPages: 100, maxOcrPagesPerPdf: 30, adaptiveSessionsPerDay: 3 },
  pro: { aiGenerationsPerDay: developmentGenerationLimit ?? 100, transcriptionsPerDay: transcriptionTestLimits?.transcriptionsPerDay ?? 20, transcriptionMinutesPerMonth: transcriptionTestLimits?.transcriptionMinutesPerMonth ?? 1_000, maxLectureMinutes: transcriptionTestLimits?.maxLectureMinutes ?? 90, lectureChatMessagesPerDay: 200, maxPdfBytes: 25 * MB, maxPdfPages: 200, maxOcrPagesPerPdf: 60, adaptiveSessionsPerDay: 20 },
};

export const PLAN_FEATURES: Record<PlanType, PlanFeatures> = {
  guest: { manualNotes: true, pdfUpload: true, flashcards: true, quizzes: true, lectureRecording: true, askBuddy: true, adaptivePractice: true, saveContent: false, persistentHistory: false, spacedRepetition: false, export: false, mistakeNotebook: false, analytics: "session", studyPlan: "preview" },
  free: { manualNotes: true, pdfUpload: true, flashcards: true, quizzes: true, lectureRecording: true, askBuddy: true, adaptivePractice: true, saveContent: true, persistentHistory: true, spacedRepetition: true, export: true, mistakeNotebook: true, analytics: "basic", studyPlan: "basic" },
  pro: { manualNotes: true, pdfUpload: true, flashcards: true, quizzes: true, lectureRecording: true, askBuddy: true, adaptivePractice: true, saveContent: true, persistentHistory: true, spacedRepetition: true, export: true, mistakeNotebook: true, analytics: "advanced", studyPlan: "personalized" },
};

/** Hard infrastructure ceilings; a plan can never bypass these. */
export const TECHNICAL_LIMITS = { maxPdfBytes: 25 * MB, maxPdfPages: 200, maxOcrPagesPerPdf: 60, maxLectureMinutes: 90 } as const;

export const GENERATION_RATE_LIMIT = { requests: 5, windowMs: 60_000 } as const;

export const GENERATION_RESERVATION_TIMEOUT_MS = 15 * 60_000;

export const TRANSCRIPTION_RATE_LIMIT = { requests: 3, windowMs: 60_000 } as const;
export const TRANSCRIPTION_RESERVATION_TIMEOUT_MS = 30 * 60_000;
export const LECTURE_CHAT_RATE_LIMIT = { requests: 12, windowMs: 60_000 } as const;
export const LECTURE_CHAT_RESERVATION_TIMEOUT_MS = 5 * 60_000;

export function planLabel(plan: PlanType) {
  if (plan === "pro") return "Buddy AI Pro";
  return plan === "free" ? "Free" : "Guest";
}

export function planLimits(plan: PlanType) { return PLAN_LIMITS[plan]; }
export function planFeatures(plan: PlanType) { return PLAN_FEATURES[plan]; }
