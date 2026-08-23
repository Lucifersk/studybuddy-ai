"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { ChatGPTUser } from "../chatgpt-auth";
import type { LearningInsightsData, MasteryStatus, TopicInsight } from "../services/learningAnalyticsTypes";
import { PersistenceRequestError } from "../services/studyPersistenceClient";
import { AppHeader } from "./AppHeader";

const STATUS_LABELS: Record<MasteryStatus, string> = { insufficient_data: "Not enough activity yet", needs_review: "Needs Review", developing: "Developing", good: "Good", strong: "Strong" };
const TREND_LABELS = { improving: "↑ Improving", stable: "→ Stable", needs_attention: "↓ Needs Attention" } as const;

async function loadInsights() {
  const response = await fetch("/api/progress", { cache: "no-store" });
  const body = await response.json().catch(() => ({})) as LearningInsightsData & { error?: string };
  if (!response.ok) throw new PersistenceRequestError(body.error || "Learning insights couldn't load.", response.status);
  return body;
}

function StatusPill({ topic }: { topic: TopicInsight }) {
  return <span className={`mastery-status ${topic.status}`}>{STATUS_LABELS[topic.status]}</span>;
}

function TopicCard({ topic, onOpen }: { topic: TopicInsight; onOpen: () => void }) {
  return <button type="button" className="insight-topic-card" onClick={onOpen} aria-label={`View learning details for ${topic.title}`}>
    <span className="topic-card-heading"><span><b>{topic.title}</b>{topic.parentTitle && <small>{topic.parentTitle}</small>}</span><strong>{topic.score === null ? "—" : topic.score}</strong></span>
    <span className="topic-card-state"><StatusPill topic={topic} />{topic.trend && <i>{TREND_LABELS[topic.trend]}</i>}</span>
    <span className="mastery-bar" aria-label={topic.score === null ? "Progress estimate unavailable" : `Progress estimate ${topic.score} out of 100`}><i style={{ width: `${topic.score ?? 0}%` }} /></span>
    <span className="topic-card-reason">{topic.explanation}</span>
  </button>;
}

function TopicDetail({ topic, onClose }: { topic: TopicInsight; onClose: () => void }) {
  return <section className="topic-detail-card" aria-labelledby="topic-detail-title">
    <header><div><span className="step-label">Topic detail</span><h2 id="topic-detail-title">{topic.title}</h2>{topic.parentTitle && <p>{topic.parentTitle}</p>}</div><button type="button" className="text-button" onClick={onClose}>Close</button></header>
    <div className="topic-detail-status"><StatusPill topic={topic} />{topic.score !== null && <b>{topic.score} / 100</b>}{topic.trend && <span>{TREND_LABELS[topic.trend]}</span>}<small>Evidence: {topic.confidence}</small></div>
    {topic.status === "insufficient_data" ? <p className="low-data-copy">More practice needed before Buddy AI can estimate your progress. Complete a quiz or review related flashcards.</p> : <p className="topic-detail-explanation">{topic.explanation}</p>}
    <div className="topic-signal-grid">
      <article><small>Quiz accuracy</small><b>{topic.quizAccuracy === null ? "—" : `${topic.quizAccuracy}%`}</b><span>{topic.quizAnswerCount} answers</span></article>
      <article><small>Flashcard success</small><b>{topic.reviewSuccessRate === null ? "—" : `${topic.reviewSuccessRate}%`}</b><span>{topic.reviewCount} reviews</span></article>
      <article><small>Hard / Again</small><b>{topic.hardAgainCount}</b><span>review ratings</span></article>
      <article><small>Tutor evidence</small><b>{topic.tutorSignalCount}</b><span>diagnostic signals</span></article>
    </div>
    {topic.actions.length > 0 && <div className="topic-review-actions" aria-label="Review this topic">{topic.actions.map((action) => <a key={`${action.label}-${action.href}`} className={`${action.primary ? "primary" : "secondary"}-button link-button`} href={action.href}>{action.label}</a>)}</div>}
  </section>;
}

export function LearningInsightsApp({ user, signInPath, signOutPath, initialLectureId = null }: { user: ChatGPTUser; signInPath: string; signOutPath: string; initialLectureId?: string | null }) {
  const [data, setData] = useState<LearningInsightsData | null>(null);
  const [error, setError] = useState("");
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const load = useCallback(() => { setError(""); setData(null); void loadInsights().then(setData).catch((caught) => { if (caught instanceof PersistenceRequestError && caught.status === 401) { window.location.assign(signInPath); return; } setError(caught instanceof Error ? caught.message : "Learning insights couldn't load."); }); }, [signInPath]);
  useEffect(() => { const timer = window.setTimeout(load, 0); return () => window.clearTimeout(timer); }, [load]);
  const selected = useMemo(() => data?.topics.find((topic) => topic.key === selectedKey) || null, [data, selectedKey]);
  const visibleTopics = data?.topics.filter((topic) => !initialLectureId || topic.lectureId === initialLectureId) || [];
  const weakTopics = visibleTopics.filter((topic) => topic.status === "needs_review" || topic.status === "developing").sort((a, b) => (a.score ?? 101) - (b.score ?? 101));
  const strongTopics = visibleTopics.filter((topic) => topic.status === "strong").sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  const activeTopics = visibleTopics.filter((topic) => topic.status !== "insufficient_data");

  return <main className="app-shell progress-shell">
    <AppHeader user={user} signInPath={signInPath} signOutPath={signOutPath} active="progress" />
    <section className="progress-page">
      <header className="progress-hero"><div><span className="step-label">Private learning analytics</span><h1>Your Learning Insights</h1><p>See where recent quizzes, scheduled reviews, and diagnostic tutor feedback suggest studying next.</p></div><div className="welcome-actions"><a className="primary-button link-button" href="/adaptive">Practice Weak Topics</a><a className="secondary-button link-button" href="/study-plan">Create Study Plan</a><a className="secondary-button link-button" href="/dashboard">Back to Dashboard</a></div></header>
      {!data && !error && <div className="dashboard-loading" role="status" aria-label="Loading learning insights"><i /><i /><i /></div>}
      {error && <div className="dashboard-error" role="alert"><b>Insights couldn’t load</b><p>{error}</p><button className="secondary-button" onClick={load}>Try again</button></div>}
      {data && visibleTopics.every((topic) => topic.signalCount === 0) && <section className="insights-empty"><span aria-hidden="true">✦</span><h2>Not enough study activity yet</h2><p>Complete a quiz or review some flashcards to start seeing learning insights.</p><a className="primary-button link-button" href={initialLectureId ? `/lecture/${encodeURIComponent(initialLectureId)}` : "/dashboard"}>Choose something to study</a></section>}
      {data && visibleTopics.some((topic) => topic.signalCount > 0) && <>
        <section className="analytics-overview" aria-label="Learning overview">
          <article><small>Topics studied</small><b>{data.overview.topicsStudied}</b></article><article><small>Reviews completed</small><b>{data.overview.reviewsCompleted}</b></article><article><small>Quiz accuracy</small><b>{data.overview.quizAccuracy === null ? "—" : `${data.overview.quizAccuracy}%`}</b></article><article><small>Cards reviewed</small><b>{data.overview.cardsReviewed}</b></article><article><small>Needs review</small><b>{data.overview.needsReview}</b></article><article><small>Strong topics</small><b>{data.overview.strong}</b></article>
        </section>
        <section className="recent-performance" aria-labelledby="recent-performance-heading"><div><span className="step-label">Last 7 days</span><h2 id="recent-performance-heading">Recent Progress</h2></div><p><b>{data.recent.quizAccuracy === null ? "—" : `${data.recent.quizAccuracy}%`}</b><span>Quiz accuracy</span></p><p><b>{data.recent.flashcardsReviewed}</b><span>Flashcards reviewed</span></p><p><b>{data.recent.topicsImproved}</b><span>Topics improving</span></p></section>
        {selected && <TopicDetail topic={selected} onClose={() => setSelectedKey(null)} />}
        <div className="insight-columns">
          <section className="insight-list" aria-labelledby="weak-topics-heading"><header><div><span className="step-label">Recommended review</span><h2 id="weak-topics-heading">Needs Review</h2></div><small>{weakTopics.length} topics</small></header>{weakTopics.length ? weakTopics.map((topic) => <TopicCard key={topic.key} topic={topic} onOpen={() => setSelectedKey(topic.key)} />) : <p className="insight-list-empty">No topics currently need focused review.</p>}</section>
          <section className="insight-list" aria-labelledby="strong-topics-heading"><header><div><span className="step-label">Keep it up</span><h2 id="strong-topics-heading">Strong Topics</h2></div><small>{strongTopics.length} topics</small></header>{strongTopics.length ? strongTopics.map((topic) => <TopicCard key={topic.key} topic={topic} onOpen={() => setSelectedKey(topic.key)} />) : <p className="insight-list-empty">Strong topics will appear after enough successful practice.</p>}</section>
        </div>
        <section className="all-topic-section" aria-labelledby="all-topics-heading"><header><div><span className="step-label">All evidence</span><h2 id="all-topics-heading">{initialLectureId ? "Lecture Chapters" : "Topics & Chapters"}</h2></div><small>{activeTopics.length} estimated · {visibleTopics.length - activeTopics.length} awaiting activity</small></header><div className="all-topic-grid">{visibleTopics.map((topic) => <TopicCard key={topic.key} topic={topic} onOpen={() => setSelectedKey(topic.key)} />)}</div></section>
      </>}
    </section>
  </main>;
}
