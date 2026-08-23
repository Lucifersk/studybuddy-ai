import assert from "node:assert/strict";
import test from "node:test";
import {
  DAILY_NEW_CARD_LIMIT,
  DAY_MS,
  INITIAL_REVIEW_STATE,
  REVIEW_SESSION_LIMIT,
  calculateNextReview,
  isDueAt,
  localDayBounds,
} from "../app/utils/spacedRepetition.ts";

const reviewedAt = Date.parse("2026-08-23T06:30:00.000Z");

test("new-card ratings produce deterministic learning intervals", () => {
  const again = calculateNextReview(INITIAL_REVIEW_STATE, "again", reviewedAt);
  assert.deepEqual({ interval: again.intervalDays, ease: again.easeFactor, repetitions: again.repetitions, status: again.status }, { interval: 1, ease: 2.3, repetitions: 0, status: "learning" });
  assert.equal(again.nextReviewAt, reviewedAt + DAY_MS);

  const good = calculateNextReview(INITIAL_REVIEW_STATE, "good", reviewedAt);
  assert.deepEqual({ interval: good.intervalDays, ease: good.easeFactor, repetitions: good.repetitions, status: good.status }, { interval: 1, ease: 2.5, repetitions: 1, status: "learning" });

  const easy = calculateNextReview(INITIAL_REVIEW_STATE, "easy", reviewedAt);
  assert.deepEqual({ interval: easy.intervalDays, ease: easy.easeFactor, repetitions: easy.repetitions, status: easy.status }, { interval: 2, ease: 2.65, repetitions: 1, status: "learning" });
});

test("review cards grow conservatively for Hard and more strongly for Good and Easy", () => {
  const current = { ...INITIAL_REVIEW_STATE, status: "review", intervalDays: 4, repetitions: 3, totalReviews: 6, correctReviews: 5, incorrectReviews: 1 };
  const hard = calculateNextReview(current, "hard", reviewedAt);
  const good = calculateNextReview(current, "good", reviewedAt);
  const easy = calculateNextReview({ ...current, intervalDays: 5 }, "easy", reviewedAt);
  assert.deepEqual({ interval: hard.intervalDays, ease: hard.easeFactor }, { interval: 6, ease: 2.35 });
  assert.deepEqual({ interval: good.intervalDays, ease: good.easeFactor }, { interval: 9, ease: 2.5 });
  assert.deepEqual({ interval: easy.intervalDays, ease: easy.easeFactor }, { interval: 12, ease: 2.65 });
});

test("mature cards rated Again reset into relearning and update counters", () => {
  const current = { ...INITIAL_REVIEW_STATE, status: "review", intervalDays: 30, repetitions: 8, totalReviews: 10, correctReviews: 9, incorrectReviews: 1 };
  const next = calculateNextReview(current, "again", reviewedAt);
  assert.deepEqual({ status: next.status, interval: next.intervalDays, repetitions: next.repetitions, total: next.totalReviews, correct: next.correctReviews, incorrect: next.incorrectReviews }, { status: "learning", interval: 1, repetitions: 0, total: 11, correct: 9, incorrect: 2 });
});

test("due checks distinguish now, later today, tomorrow, and overdue dates", () => {
  assert.equal(isDueAt(reviewedAt, reviewedAt), true);
  assert.equal(isDueAt(reviewedAt + 60_000, reviewedAt), false);
  assert.equal(isDueAt(reviewedAt + DAY_MS, reviewedAt), false);
  assert.equal(isDueAt(reviewedAt - DAY_MS, reviewedAt), true);
  assert.equal(isDueAt(reviewedAt - 21 * DAY_MS, reviewedAt), true);
  assert.equal(isDueAt(null, reviewedAt), false);
});

test("local day bounds respect timezone offsets and configured session limits", () => {
  const bounds = localDayBounds(Date.parse("2026-08-23T20:30:00.000Z"), -330);
  assert.equal(new Date(bounds.start).toISOString(), "2026-08-23T18:30:00.000Z");
  assert.equal(bounds.end - bounds.start, DAY_MS);
  assert.equal(DAILY_NEW_CARD_LIMIT, 20);
  assert.equal(REVIEW_SESSION_LIMIT, 50);
});
