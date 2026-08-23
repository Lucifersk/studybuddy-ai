export type PlanType = "guest" | "free" | "pro";

export const PLAN_LIMITS: Record<PlanType, { aiGenerationsPerDay: number; transcriptionsPerDay: number; lectureChatMessagesPerDay: number }> = {
  guest: { aiGenerationsPerDay: 3, transcriptionsPerDay: 1, lectureChatMessagesPerDay: 5 },
  free: { aiGenerationsPerDay: 10, transcriptionsPerDay: 3, lectureChatMessagesPerDay: 20 },
  pro: { aiGenerationsPerDay: 100, transcriptionsPerDay: 20, lectureChatMessagesPerDay: 200 },
};

export const GENERATION_RATE_LIMIT = {
  requests: 5,
  windowMs: 60_000,
} as const;

export const GENERATION_RESERVATION_TIMEOUT_MS = 15 * 60_000;

export const TRANSCRIPTION_RATE_LIMIT = { requests: 3, windowMs: 60_000 } as const;
export const TRANSCRIPTION_RESERVATION_TIMEOUT_MS = 30 * 60_000;
export const LECTURE_CHAT_RATE_LIMIT = { requests: 12, windowMs: 60_000 } as const;
export const LECTURE_CHAT_RESERVATION_TIMEOUT_MS = 5 * 60_000;

export function planLabel(plan: PlanType) {
  if (plan === "pro") return "Buddy AI Pro";
  return plan === "free" ? "Free" : "Guest";
}
