"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import type { ChatGPTUser } from "../chatgpt-auth";
import type { DashboardData, DashboardQuizAttempt, DashboardStudySet } from "../services/dashboardTypes";
import { loadDashboardRequest, PersistenceRequestError } from "../services/studyPersistenceClient";
import { AppHeader } from "./AppHeader";

type Props = { user: ChatGPTUser; signInPath: string; signOutPath: string };
const SESSION_KEY = "buddy-ai:auth-redirect-study-session";

function friendlyDate(value: string) {
  const date = new Date(value);
  const today = new Date();
  const day = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const todayDay = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const difference = Math.round((todayDay - day) / 86_400_000);
  if (difference === 0) return "Today";
  if (difference === 1) return "Yesterday";
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: date.getFullYear() === today.getFullYear() ? undefined : "numeric" }).format(date);
}

function firstName(user: ChatGPTUser) {
  const value = user.fullName || user.email.split("@")[0] || "there";
  return value.trim().split(/\s+/)[0];
}

function StudySetCard({ set }: { set: DashboardStudySet }) {
  return (
    <article className="dashboard-set-card">
      <div className={`source-icon ${set.sourceType}`} aria-hidden="true">{set.sourceType === "pdf" ? "PDF" : "Aa"}</div>
      <div className="set-card-body">
        <div className="set-card-heading"><h3>{set.title}</h3>{set.latestScore !== null && <span>{set.latestScore}% latest</span>}</div>
        <p>{set.sourceType === "pdf" ? set.sourceFileName || "PDF material" : "Pasted notes"} · {friendlyDate(set.updatedAt)}</p>
        <div className="set-counts">
          <span>{set.flashcardCount} flashcard{set.flashcardCount === 1 ? "" : "s"}</span>
          <span>{set.quizQuestionCount} quiz question{set.quizQuestionCount === 1 ? "" : "s"}</span>
        </div>
      </div>
      <a className="open-set" href={`/study/${encodeURIComponent(set.id)}`} aria-label={`Open ${set.title}`}>Open <span>→</span></a>
    </article>
  );
}

function AttemptRow({ attempt }: { attempt: DashboardQuizAttempt }) {
  return (
    <a className="attempt-row" href={`/study/${encodeURIComponent(attempt.studySetId)}?attempt=${encodeURIComponent(attempt.id)}`}>
      <span className="attempt-score">{attempt.percentage}%</span>
      <span><b>{attempt.studySetTitle}</b><small>{attempt.score} of {attempt.totalQuestions} correct · {friendlyDate(attempt.completedAt)}</small></span>
      <i aria-hidden="true">→</i>
    </a>
  );
}

export function DashboardApp({ user, signInPath, signOutPath }: Props) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState("");
  const [hasSession, setHasSession] = useState(false);

  const load = useCallback(() => {
    setError("");
    setData(null);
    void loadDashboardRequest().then(setData).catch((caught) => {
      if (caught instanceof PersistenceRequestError && caught.status === 401) { window.location.assign(signInPath); return; }
      setError(caught instanceof Error ? caught.message : "We couldn't load your dashboard.");
    });
  }, [signInPath]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setHasSession(Boolean(window.sessionStorage.getItem(SESSION_KEY)));
      load();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  return (
    <main className="app-shell dashboard-shell">
      <AppHeader user={user} signInPath={signInPath} signOutPath={signOutPath} active="dashboard" />
      <section className="dashboard-page">
        <header className="dashboard-welcome">
          <div><span className="step-label">Your study space</span><h1>Welcome back, {firstName(user)}.</h1><p>Pick up where you left off or turn something new into a study set.</p></div>
          <div className="welcome-actions">
            {hasSession && <Link className="secondary-button link-button" href="/">Continue session</Link>}
            <Link className="primary-button link-button" href="/?new=1">＋ New Study</Link>
          </div>
        </header>

        {!data && !error && <div className="dashboard-loading" role="status" aria-label="Loading dashboard"><i /><i /><i /></div>}
        {error && <div className="dashboard-error" role="alert"><b>Dashboard couldn’t load</b><p>{error}</p><button className="secondary-button" onClick={load}>Try again</button></div>}

        {data && (
          <>
            <div className="progress-summary" aria-label="Study progress">
              <article><small>Study sets</small><b>{data.progress.totalStudySets}</b></article>
              <article><small>Quiz attempts</small><b>{data.progress.totalAttempts}</b></article>
              <article><small>Average score</small><b>{data.progress.averageScore === null ? "—" : `${data.progress.averageScore}%`}</b></article>
            </div>

            {data.studySets.length === 0 ? (
              <section className="dashboard-empty">
                <span aria-hidden="true">✦</span><h2>Your study space is ready</h2><p>Create and save your first study set. It will appear here automatically.</p><Link className="primary-button link-button" href="/?new=1">Create your first study set</Link>
              </section>
            ) : (
              <div className="dashboard-columns">
                <section className="dashboard-section">
                  <div className="dashboard-section-heading"><div><span className="step-label">Library</span><h2>Recent Study Sets</h2></div><small>Latest {data.studySets.length}</small></div>
                  <div className="study-set-list">{data.studySets.map((set) => <StudySetCard key={set.id} set={set} />)}</div>
                </section>
                <section className="dashboard-section activity-section">
                  <div className="dashboard-section-heading"><div><span className="step-label">Progress</span><h2>Recent Quiz Activity</h2></div></div>
                  {data.recentAttempts.length ? <div className="attempt-list">{data.recentAttempts.map((attempt) => <AttemptRow key={attempt.id} attempt={attempt} />)}</div> : <div className="activity-empty"><b>No quiz attempts yet</b><p>Take a saved quiz and your scores will appear here.</p></div>}
                </section>
              </div>
            )}
          </>
        )}
      </section>
    </main>
  );
}
