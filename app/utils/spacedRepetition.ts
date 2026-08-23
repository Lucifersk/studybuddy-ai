import type { FlashcardReviewState, ReviewRating, ReviewStatus } from "../types";

export const DAILY_NEW_CARD_LIMIT = 20;
export const REVIEW_SESSION_LIMIT = 50;
export const DAY_MS = 86_400_000;

export type ReviewScheduleState = Pick<FlashcardReviewState,
  "status" | "easeFactor" | "intervalDays" | "repetitions" | "totalReviews" | "correctReviews" | "incorrectReviews"
>;

export type NextReviewSchedule = ReviewScheduleState & {
  lastReviewedAt: number;
  nextReviewAt: number;
};

export const INITIAL_REVIEW_STATE: ReviewScheduleState = {
  status: "new",
  easeFactor: 2.5,
  intervalDays: 0,
  repetitions: 0,
  totalReviews: 0,
  correctReviews: 0,
  incorrectReviews: 0,
};

function boundedEase(value: number) {
  return Math.min(3, Math.max(1.3, Math.round(value * 100) / 100));
}

function intervalForRating(current: ReviewScheduleState, rating: ReviewRating) {
  if (rating === "again") return 1;
  if (rating === "hard") {
    if (current.intervalDays <= 0) return 1;
    return Math.max(current.intervalDays + 1, Math.ceil(current.intervalDays * 1.5));
  }
  if (rating === "good") {
    if (current.intervalDays <= 0) return 1;
    if (current.intervalDays === 1) return 3;
    return Math.max(current.intervalDays + 1, Math.round(current.intervalDays * 2.3));
  }
  if (current.intervalDays <= 0) return 2;
  if (current.intervalDays <= 2) return 5;
  return Math.max(current.intervalDays + 1, Math.round(current.intervalDays * 2.4));
}

function statusAfterRating(current: ReviewScheduleState, rating: ReviewRating): ReviewStatus {
  if (rating === "again") return "learning";
  return current.repetitions + 1 >= 2 ? "review" : "learning";
}

export function calculateNextReview(current: ReviewScheduleState, rating: ReviewRating, reviewedAt = Date.now()): NextReviewSchedule {
  const intervalDays = intervalForRating(current, rating);
  const easeDelta = rating === "again" ? -0.2 : rating === "hard" ? -0.15 : rating === "easy" ? 0.15 : 0;
  const correct = rating !== "again";
  return {
    status: statusAfterRating(current, rating),
    easeFactor: boundedEase(current.easeFactor + easeDelta),
    intervalDays,
    repetitions: rating === "again" ? 0 : current.repetitions + 1,
    lastReviewedAt: reviewedAt,
    nextReviewAt: reviewedAt + intervalDays * DAY_MS,
    totalReviews: current.totalReviews + 1,
    correctReviews: current.correctReviews + (correct ? 1 : 0),
    incorrectReviews: current.incorrectReviews + (correct ? 0 : 1),
  };
}

export function isDueAt(nextReviewAt: number | null, now = Date.now()) {
  return nextReviewAt !== null && nextReviewAt <= now;
}

export function localDayBounds(now: number, timezoneOffsetMinutes: number) {
  const safeOffset = Number.isFinite(timezoneOffsetMinutes) ? Math.max(-840, Math.min(840, Math.trunc(timezoneOffsetMinutes))) : 0;
  const shifted = new Date(now - safeOffset * 60_000);
  const start = Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()) + safeOffset * 60_000;
  return { start, end: start + DAY_MS };
}
