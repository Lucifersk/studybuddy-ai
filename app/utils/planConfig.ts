export type PlanType = "guest" | "free" | "pro";

export const PLAN_LIMITS: Record<PlanType, { aiGenerationsPerDay: number }> = {
  guest: { aiGenerationsPerDay: 3 },
  free: { aiGenerationsPerDay: 10 },
  pro: { aiGenerationsPerDay: 100 },
};

export const GENERATION_RATE_LIMIT = {
  requests: 5,
  windowMs: 60_000,
} as const;

export const GENERATION_RESERVATION_TIMEOUT_MS = 15 * 60_000;

export function planLabel(plan: PlanType) {
  if (plan === "pro") return "Buddy AI Pro";
  return plan === "free" ? "Free" : "Guest";
}
