"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Flashcard, ReviewRating } from "../types";

export type ReviewCompletionStats = { reviewed: number; strong: number; needsPractice: number };

type ScheduledReview = {
  onRate: (cardIndex: number, rating: ReviewRating, clientReviewKey: string) => Promise<void>;
  onComplete: (stats: ReviewCompletionStats) => void;
};

type Props = { cards: Flashcard[]; onStartOver: () => void; savePanel?: ReactNode; startOverLabel?: string; scheduledReview?: ScheduledReview; onComplete?: () => void; };

const REVIEW_RATINGS: Array<{ rating: ReviewRating; shortcut: string; hint: string }> = [
  { rating: "again", shortcut: "1", hint: "Didn't remember" },
  { rating: "hard", shortcut: "2", hint: "Remembered with effort" },
  { rating: "good", shortcut: "3", hint: "Remembered" },
  { rating: "easy", shortcut: "4", hint: "Knew immediately" },
];

export function FlashcardScreen({ cards, onStartOver, savePanel, startOverLabel = "Start over", scheduledReview, onComplete }: Props) {
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [known, setKnown] = useState<Set<number>>(new Set());
  const [unknown, setUnknown] = useState<Set<number>>(new Set());
  const [reviewStats, setReviewStats] = useState<ReviewCompletionStats>({ reviewed: 0, strong: 0, needsPractice: 0 });
  const [savingReview, setSavingReview] = useState(false);
  const [reviewError, setReviewError] = useState("");
  const [pendingReview, setPendingReview] = useState<{ rating: ReviewRating; clientReviewKey: string } | null>(null);
  const touchStart = useRef<number | null>(null);
  const reviewLock = useRef(false);

  function go(next: number) {
    setIndex(Math.max(0, Math.min(cards.length - 1, next)));
    setFlipped(false);
  }
  function mark(result: "known" | "unknown") {
    const target = result === "known" ? known : unknown;
    const opposite = result === "known" ? unknown : known;
    const updateTarget = new Set(target).add(index);
    const updateOpposite = new Set(opposite);
    updateOpposite.delete(index);
    if (result === "known") { setKnown(updateTarget); setUnknown(updateOpposite); }
    else { setUnknown(updateTarget); setKnown(updateOpposite); }
    if (new Set([...updateTarget, ...updateOpposite]).size === cards.length) onComplete?.();
    if (index < cards.length - 1) window.setTimeout(() => go(index + 1), 180);
  }

  async function rateReview(rating: ReviewRating, clientReviewKey = crypto.randomUUID()) {
    if (!scheduledReview || !flipped || savingReview || reviewLock.current) return;
    reviewLock.current = true;
    setSavingReview(true);
    setReviewError("");
    setPendingReview({ rating, clientReviewKey });
    try {
      await scheduledReview.onRate(index, rating, clientReviewKey);
      const nextStats = {
        reviewed: reviewStats.reviewed + 1,
        strong: reviewStats.strong + (rating === "good" || rating === "easy" ? 1 : 0),
        needsPractice: reviewStats.needsPractice + (rating === "again" || rating === "hard" ? 1 : 0),
      };
      setReviewStats(nextStats);
      setPendingReview(null);
      if (index === cards.length - 1) scheduledReview.onComplete(nextStats);
      else go(index + 1);
    } catch {
      setReviewError("We couldn't save this review. Check your connection and try again.");
    } finally {
      reviewLock.current = false;
      setSavingReview(false);
    }
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === " ") { event.preventDefault(); setFlipped((value) => !value); }
      if (!scheduledReview && event.key === "ArrowLeft") go(index - 1);
      if (!scheduledReview && event.key === "ArrowRight") go(index + 1);
      if (scheduledReview && flipped && !savingReview) {
        const rating = REVIEW_RATINGS.find((item) => item.shortcut === event.key)?.rating;
        if (rating) { event.preventDefault(); void rateReview(rating); }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <section className="study-screen">
      <header className="study-header">
        <div><span className="step-label">{scheduledReview ? "Today's review" : "Flashcard review"}</span><h1>{scheduledReview ? "Strengthen your memory" : "Master the key ideas"}</h1></div>
        <button className="text-button" onClick={onStartOver}>↙ {startOverLabel}</button>
      </header>
      {savePanel}
      <div className="progress-meta" aria-live="polite"><span>Card {index + 1} of {cards.length}</span><span>{scheduledReview ? `${reviewStats.reviewed} reviewed · ${cards.length - reviewStats.reviewed} remaining` : `${known.size} known · ${unknown.size} to review`}</span></div>
      <div className="progress-track"><i style={{ width: `${((index + 1) / cards.length) * 100}%` }} /></div>

      <button
        type="button"
        className={`flip-card${flipped ? " is-flipped" : ""}`}
        onClick={() => setFlipped(!flipped)}
        onTouchStart={(event) => { if (!scheduledReview) touchStart.current = event.touches[0].clientX; }}
        onTouchEnd={(event) => {
          if (touchStart.current === null) return;
          const distance = event.changedTouches[0].clientX - touchStart.current;
          if (Math.abs(distance) > 55) go(index + (distance < 0 ? 1 : -1));
          touchStart.current = null;
        }}
        aria-label={flipped ? "Showing answer. Activate to see question." : "Showing question. Activate to reveal answer."}
      >
        <span className="flip-card-inner">
          <span className="card-face card-front"><small>Question</small><b>{cards[index].question}</b><em>Tap to reveal the answer <span>↻</span></em></span>
          <span className="card-face card-back"><small>Answer</small><b>{cards[index].answer}</b><em>Tap to see the question <span>↻</span></em></span>
        </span>
      </button>

      {scheduledReview ? (
        <div className="scheduled-review-controls">
          {!flipped ? <p className="reveal-rating-hint">Reveal the answer before rating your recall.</p> : <div className="rating-actions" aria-label="Rate how well you remembered">
            {REVIEW_RATINGS.map((item) => <button key={item.rating} type="button" className={`rating-button ${item.rating}`} disabled={savingReview} aria-label={`${item.rating[0].toUpperCase()}${item.rating.slice(1)}: ${item.hint}`} onClick={() => void rateReview(item.rating)}><kbd>{item.shortcut}</kbd><b>{item.rating[0].toUpperCase()}{item.rating.slice(1)}</b><small>{item.hint}</small></button>)}
          </div>}
          {savingReview && <p className="review-save-status" role="status">Saving review…</p>}
          {reviewError && <div className="review-save-error" role="alert"><span>{reviewError}</span><button type="button" disabled={savingReview || !pendingReview} onClick={() => pendingReview && void rateReview(pendingReview.rating, pendingReview.clientReviewKey)}>Try Again</button></div>}
        </div>
      ) : <>
        <div className="review-actions">
          <button className="review-button unknown" onClick={() => mark("unknown")}><span>×</span>I didn’t know it</button>
          <button className="review-button known" onClick={() => mark("known")}><span>✓</span>I knew it</button>
        </div>
        <div className="card-nav">
          <button onClick={() => go(index - 1)} disabled={index === 0} aria-label="Previous card">←</button>
          <span>{cards.map((_, cardIndex) => <i key={cardIndex} className={cardIndex === index ? "active" : known.has(cardIndex) ? "done" : ""} />)}</span>
          <button onClick={() => go(index + 1)} disabled={index === cards.length - 1} aria-label="Next card">→</button>
        </div>
      </>}
      <p className="keyboard-hint">{scheduledReview ? "Tip: use Space to reveal, then 1–4 to rate" : "Tip: use ← → to navigate and Space to flip"}</p>
    </section>
  );
}
