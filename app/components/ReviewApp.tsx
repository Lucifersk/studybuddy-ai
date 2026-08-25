"use client";

import { useCallback, useEffect, useState } from "react";
import type { ChatGPTUser } from "../chatgpt-auth";
import type { ReviewSession } from "../services/dashboardTypes";
import { loadReviewSessionRequest, PersistenceRequestError, saveFlashcardReviewRequest, updateStudyPlanTaskRequest } from "../services/studyPersistenceClient";
import type { ReviewRating } from "../types";
import { AppHeader } from "./AppHeader";
import { FlashcardScreen, type ReviewCompletionStats } from "./FlashcardScreen";
import { PostStudyNextAction } from "./PostStudyNextAction";
import { trackProductEvent } from "../utils/productAnalytics";

type Props = { studySetId: string | null; planTaskId?: string | null; sessionLimit?: number; user: ChatGPTUser; signInPath: string; signOutPath: string };

export function ReviewApp({ studySetId, planTaskId = null, sessionLimit = 50, user, signInPath, signOutPath }: Props) {
  const [session, setSession] = useState<ReviewSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [complete, setComplete] = useState<ReviewCompletionStats | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    setComplete(null);
    try {
      setSession(await loadReviewSessionRequest(studySetId, sessionLimit));
    } catch (caught) {
      if (caught instanceof PersistenceRequestError && caught.status === 401) { window.location.assign(signInPath); return; }
      setError(caught instanceof Error ? caught.message : "We couldn't load your review cards.");
    } finally {
      setLoading(false);
    }
  }, [sessionLimit, signInPath, studySetId]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  async function rate(cardIndex: number, rating: ReviewRating, clientReviewKey: string) {
    const card = session?.cards[cardIndex];
    if (!card) throw new Error("Review card is unavailable.");
    await saveFlashcardReviewRequest({ flashcardId: card.id, clientReviewKey, rating });
  }

  function finish(stats: ReviewCompletionStats) {
    setComplete(stats);
    trackProductEvent("daily_review_completed", { eventContext: "due_reviews" });
    if (planTaskId) void updateStudyPlanTaskRequest(planTaskId, "completed").catch(() => undefined);
  }

  return (
    <main className="app-shell review-shell">
      <AppHeader user={user} signInPath={signInPath} signOutPath={signOutPath} active="dashboard" />
      {loading && <div className="saved-loading" role="status"><i /><b>Loading today’s review…</b></div>}
      {error && <div className="dashboard-error saved-error" role="alert"><b>Review couldn’t load</b><p>{error}</p><div><button type="button" className="secondary-button" onClick={() => void load()}>Try again</button><a className="text-link" href="/dashboard">Back to dashboard</a></div></div>}

      {!loading && !error && complete && (
        <section className="review-complete" aria-labelledby="review-complete-heading">
          <span className="review-complete-icon" aria-hidden="true">✓</span>
          <span className="step-label">Daily review</span>
          <h1 id="review-complete-heading">Review complete!</h1>
          <p>Your progress was saved after every card.</p>
          <div className="review-complete-stats">
            <span><b>{complete.reviewed}</b> Cards reviewed</span>
            <span><b>{complete.strong}</b> Good / Easy</span>
            <span><b>{complete.needsPractice}</b> Need practice</span>
          </div>
          <div className="review-complete-actions">
            <a className="primary-button link-button" href={planTaskId ? "/study-plan" : "/dashboard"}>{planTaskId ? "Continue Study Plan" : "Back to Dashboard"}</a>
            <button type="button" className="secondary-button" onClick={() => void load()}>Review More</button>
          </div>
          <PostStudyNextAction completedMessage={`${complete.reviewed} cards reviewed`} />
        </section>
      )}

      {!loading && !error && !complete && session && session.cards.length === 0 && (
        <section className="review-empty">
          <span aria-hidden="true">✦</span>
          <span className="step-label">Today’s review</span>
          <h1>{studySetId ? "No cards from this deck are due right now." : "You’re caught up for today."}</h1>
          <p>{session.summary.reviewedToday ? `You’ve reviewed ${session.summary.reviewedToday} card${session.summary.reviewedToday === 1 ? "" : "s"} today.` : "Saved flashcards will appear here when they are ready for review."}</p>
          <a className="primary-button link-button" href={studySetId ? `/study/${encodeURIComponent(studySetId)}` : "/dashboard"}>{studySetId ? "Back to study set" : "Back to Dashboard"}</a>
        </section>
      )}

      {!loading && !error && !complete && session && session.cards.length > 0 && (
        <FlashcardScreen
          cards={session.cards}
          onStartOver={() => window.location.assign(studySetId ? `/study/${encodeURIComponent(studySetId)}` : "/dashboard")}
          startOverLabel={studySetId ? "Back to set" : "Dashboard"}
          savePanel={session.summary.remainingDueCount > 0 ? <div className="review-session-note" role="status">{session.cards.length} cards in this session · {session.summary.remainingDueCount} more due afterward</div> : undefined}
          scheduledReview={{ onRate: rate, onComplete: finish }}
        />
      )}
    </main>
  );
}
