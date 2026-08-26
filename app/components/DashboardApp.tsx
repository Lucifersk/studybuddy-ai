"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type { ChatGPTUser } from "../chatgpt-auth";
import type { DashboardData, DashboardLecture, DashboardQuizAttempt, DashboardStudySet } from "../services/dashboardTypes";
import type { OnboardingSummary, StudyLevel } from "../services/onboardingPersistence";
import { loadDashboardRequest, loadOnboardingRequest, PersistenceRequestError, saveOnboardingPreferencesRequest } from "../services/studyPersistenceClient";
import { filterAndSortStudySets, type StudySetSort, type StudySetSourceFilter } from "../utils/studySetManagement";
import { AppHeader } from "./AppHeader";
import { FirstTimeDashboard } from "./FirstTimeDashboard";
import { StudySetActions } from "./StudySetActions";
import type { NextStudyAction } from "../services/retentionTypes";
import { trackProductEvent } from "../utils/productAnalytics";

type Props = { user: ChatGPTUser; signInPath: string; signOutPath: string };
const SESSION_KEY = "buddy-ai:auth-redirect-study-session";

function retentionEvent(action: NextStudyAction) {
  if (action.type === "flashcard_review" || action.type === "maintenance_review") return "daily_review_started" as const;
  if (action.type === "weak_topic") return "weak_topic_review_started" as const;
  if (action.type === "mistake_review") return "mistake_review_started" as const;
  if (action.type === "unfinished_study") return "continue_studying_clicked" as const;
  return "start_studying_clicked" as const;
}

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

function StudySetCard({ set, signInPath, onRenamed, onDeleted }: { set: DashboardStudySet | DashboardLecture; signInPath: string; onRenamed: (title: string, updatedAt: string) => void; onDeleted: () => void }) {
  const lecture = set.sourceType === "lecture";
  const readyCount = lecture ? 0 : Math.min(50, set.reviewDueCount + Math.min(20, set.reviewNewCount));
  return (
    <article className="dashboard-set-card">
      <div className={`source-icon ${set.sourceType}`} aria-hidden="true">{set.sourceType === "pdf" ? "PDF" : lecture ? "●" : "Aa"}</div>
      <div className="set-card-body">
        <div className="set-card-heading"><h3>{set.title}</h3>{!lecture && set.latestScore !== null && <span>{set.latestScore}% latest</span>}</div>
        <p>{set.sourceType === "pdf" ? set.sourceFileName || "PDF material" : lecture ? "Lecture" : "Pasted notes"} · {friendlyDate(set.updatedAt)}</p>
        <div className="set-counts">
          {lecture ? <><span>✓ Transcript</span>{set.chapterCount > 0 && <span className="set-notes-ready">✓ {set.chapterCount} Chapters</span>}{set.hasAiNotes && <span className="set-notes-ready">✓ AI Notes</span>}{set.flashcardCount > 0 && <span className="set-notes-ready">✓ {set.flashcardCount} Flashcards</span>}{set.quizQuestionCount > 0 && <span className="set-notes-ready">✓ {set.quizQuestionCount} Quiz</span>}<span>{Math.max(1, Math.round(set.durationSeconds / 60))} min</span></> : <><span>{set.flashcardCount} flashcard{set.flashcardCount === 1 ? "" : "s"}</span><span>{set.quizQuestionCount} quiz question{set.quizQuestionCount === 1 ? "" : "s"}</span></>}
          {readyCount > 0 && <span className="set-review-count">{readyCount} ready to review</span>}
        </div>
      </div>
      <div className="set-card-actions">
        {lecture && <a className="open-set ask-set" href={`/lecture/${encodeURIComponent(set.id)}?tab=tutor`} aria-label={`Ask Buddy about ${set.title}`}>Ask Buddy</a>}
        <a className="open-set" href={lecture ? `/lecture/${encodeURIComponent(set.id)}` : `/study/${encodeURIComponent(set.id)}`} aria-label={`Open ${set.title}`}>Open <span>→</span></a>
        <StudySetActions studySetId={set.id} title={set.title} signInPath={signInPath} onRenamed={onRenamed} onDeleted={onDeleted} resourceType={lecture ? "lecture" : "study-set"} />
      </div>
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
  const [query, setQuery] = useState("");
  const [sourceFilter, setSourceFilter] = useState<StudySetSourceFilter>("all");
  const [sort, setSort] = useState<StudySetSort>("updated");
  const [notice, setNotice] = useState("");
  const [onboarding, setOnboarding] = useState<OnboardingSummary | null>(null);
  const [doneForToday, setDoneForToday] = useState(false);
  const [continuationLater, setContinuationLater] = useState(false);

  const load = useCallback(() => {
    setError("");
    setData(null);
    setOnboarding(null);
    void (async () => {
      try {
        try {
          const { onboarding: summary } = await loadOnboardingRequest();
          setOnboarding(summary);
          if (summary.isFirstTime) return;
        } catch (caught) {
          if (caught instanceof PersistenceRequestError && caught.status === 401) throw caught;
          // Onboarding detection must never prevent access to the established dashboard.
        }
        setData(await loadDashboardRequest());
      } catch (caught) {
        if (caught instanceof PersistenceRequestError && caught.status === 401) { window.location.assign(signInPath); return; }
        setError(caught instanceof Error ? caught.message : "We couldn't load your dashboard.");
      }
    })();
  }, [signInPath]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setHasSession(Boolean(window.sessionStorage.getItem(SESSION_KEY)));
      const url = new URL(window.location.href);
      if (url.searchParams.get("deleted") === "1") {
        setNotice("Study set deleted.");
        url.searchParams.delete("deleted");
        window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
      }
      load();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  useEffect(() => {
    if (!data?.retention || onboarding?.isFirstTime) return;
    const key = `buddy-ai:done-for-today:${data.retention.localDate}`;
    const timer = window.setTimeout(() => {
      setDoneForToday(window.sessionStorage.getItem(key) === "1");
      setContinuationLater(window.sessionStorage.getItem(`${key}:continuation`) === "1");
    }, 0);
    trackProductEvent("today_viewed", { plan: data.planOverview?.plan.type || "free", eventContext: "today_dashboard" });
    if (data.retention.returning.state === "inactive" || data.retention.returning.state === "long_inactive") trackProductEvent("returning_user_opened", { plan: data.planOverview?.plan.type || "free", eventContext: data.retention.returnReason });
    return () => window.clearTimeout(timer);
  }, [data, onboarding?.isFirstTime]);

  const libraryItems = useMemo(() => data ? [...data.studySets, ...data.lectures] : [], [data]);
  const visibleSets = useMemo(() => filterAndSortStudySets(libraryItems, query, sourceFilter, sort), [libraryItems, query, sourceFilter, sort]);
  const controlsActive = Boolean(query.trim()) || sourceFilter !== "all" || sort !== "updated";

  function renamed(setId: string, title: string, updatedAt: string) {
    setData((current) => current ? {
      ...current,
      studySets: current.studySets.map((set) => set.id === setId ? { ...set, title, updatedAt } : set),
      lectures: current.lectures.map((lecture) => lecture.id === setId ? { ...lecture, title, updatedAt } : lecture),
      recentAttempts: current.recentAttempts.map((attempt) => attempt.studySetId === setId ? { ...attempt, studySetTitle: title } : attempt),
    } : current);
    setNotice("Study set renamed.");
  }

  function deleted(setId: string) {
    setData((current) => current ? {
      ...current,
      studySets: current.studySets.filter((set) => set.id !== setId),
      lectures: current.lectures.filter((lecture) => lecture.id !== setId),
      recentAttempts: current.recentAttempts.filter((attempt) => attempt.studySetId !== setId),
    } : current);
    setNotice("Study set deleted.");
    void loadDashboardRequest().then(setData).catch(() => undefined);
  }

  function clearControls() {
    setQuery(""); setSourceFilter("all"); setSort("updated");
  }

  async function savePreferences(value: { studyLevel: StudyLevel | null; subject: string | null }) {
    const result = await saveOnboardingPreferencesRequest({ ...value, dismissed: false });
    setOnboarding(result.onboarding);
  }

  async function dismissOnboarding() {
    const result = await saveOnboardingPreferencesRequest({ studyLevel: onboarding?.studyLevel || null, subject: onboarding?.subject || null, dismissed: true });
    setOnboarding(result.onboarding);
    setData(await loadDashboardRequest());
  }

  function markDoneForToday() {
    if (!data?.retention) return;
    window.sessionStorage.setItem(`buddy-ai:done-for-today:${data.retention.localDate}`, "1");
    setDoneForToday(true);
    trackProductEvent("done_for_today", { plan: data.planOverview?.plan.type || "free", eventContext: data.retention.today.caughtUp ? "caught_up" : data.retention.returnReason });
    void fetch("/api/notifications/day-status", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ localDate: data.retention.localDate, done: true }) });
  }

  function resumeToday() {
    if (!data?.retention) return;
    window.sessionStorage.removeItem(`buddy-ai:done-for-today:${data.retention.localDate}`);
    setDoneForToday(false);
    void fetch("/api/notifications/day-status", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ localDate: data.retention.localDate, done: false }) });
  }

  function dismissReminder() {
    const id = data?.notification?.id;
    if (!id) return;
    setData((current) => current ? { ...current, notification: null } : current);
    void fetch(`/api/notifications/${encodeURIComponent(id)}`, { method: "DELETE" });
  }

  function openReminder() {
    const current = data?.notification;
    if (!current?.id) return;
    void fetch(`/api/notifications/${encodeURIComponent(current.id)}`, { method: "PATCH" });
    if (current.type !== "referral_reward") trackProductEvent("reminder_opened", { eventContext: current.type === "due_review" ? "due_review_reminder" : current.type === "study_plan" ? "study_plan_reminder" : current.type === "exam" ? "exam_reminder" : current.type === "mistake_review" ? "mistake_reminder" : current.type === "weak_topic" ? "weak_topic_reminder" : current.type === "weekly_progress" ? "weekly_summary" : "inactivity_reminder" });
  }

  function postponeContinuation() {
    if (!data?.retention) return;
    window.sessionStorage.setItem(`buddy-ai:done-for-today:${data.retention.localDate}:continuation`, "1");
    setContinuationLater(true);
  }

  return (
    <main className="app-shell dashboard-shell">
      <AppHeader user={user} signInPath={signInPath} signOutPath={signOutPath} active="dashboard" />
      <section className="dashboard-page">
        {onboarding?.isFirstTime ? <FirstTimeDashboard user={user} onboarding={onboarding} hasSession={hasSession} onDismiss={dismissOnboarding} onSavePreferences={savePreferences} /> : <header className="dashboard-welcome returning-welcome">
          <div><span className="step-label">Your study space</span><h1>Welcome back, {firstName(user)}.</h1><p>{data?.retention?.returning.message || "Here’s the most useful next step for today."}</p></div>
          <div className="welcome-actions">{hasSession && <Link className="secondary-button link-button" href="/start">Continue session</Link>}<Link className="secondary-button link-button" href="/start?new=1">＋ New Study</Link></div>
        </header>}
        {notice && <div className="dashboard-notice" role="status"><span>✓</span>{notice}<button type="button" onClick={() => setNotice("")} aria-label="Dismiss message">×</button></div>}
        {data?.notification && (!doneForToday || data.notification.type === "referral_reward") && <aside className="study-reminder" aria-label={data.notification.type === "referral_reward" ? "Account reward" : "Study reminder"}><div><span className="step-label">{data.notification.type === "referral_reward" ? "Account reward" : "Study reminder"}</span><h2>{data.notification.title}</h2><p>{data.notification.body}</p></div><div><Link className="secondary-button link-button" href={data.notification.actionHref} onClick={openReminder}>{data.notification.actionLabel}</Link><button type="button" className="reminder-dismiss" onClick={dismissReminder} aria-label="Dismiss notification">Dismiss</button></div></aside>}

        {!onboarding && !data && !error && <div className="dashboard-loading" role="status" aria-label="Loading dashboard"><i /><i /><i /></div>}
        {error && <div className="dashboard-error" role="alert"><b>Dashboard couldn’t load</b><p>{error}</p><button className="secondary-button" onClick={load}>Try again</button></div>}

        {data && !onboarding?.isFirstTime && (
          <>
            {data.retention && <section className={`today-hub ${doneForToday ? "paused" : ""}`} aria-labelledby="today-heading">
              <header className="today-hub-heading"><div><span className="step-label">Today</span><h2 id="today-heading">{doneForToday ? "Done for today" : data.retention.today.caughtUp ? "You’re caught up for today." : "Your best next study action"}</h2><p>{data.retention.today.plannedMinutes ? `${data.retention.today.plannedMinutes} min planned` : "A focused daily study loop from your saved work"}</p></div>{data.retention.exam && <div className={`today-exam ${data.retention.exam.passed ? "passed" : ""}`}><small>{data.retention.exam.title}</small><b>{data.retention.exam.passed ? "Exam date passed" : data.retention.exam.daysUntilExam === 0 ? "Exam today" : `${data.retention.exam.daysUntilExam} days away`}</b></div>}</header>
              {!doneForToday && data.retention.nextAction ? <div className="today-primary-action"><div><span className="today-action-type">{data.retention.returnReason.replaceAll("_", " ")}</span><h3>{data.retention.nextAction.title}</h3><p>{data.retention.nextAction.detail}</p>{data.retention.nextAction.estimatedMinutes && <small>About {data.retention.nextAction.estimatedMinutes} min</small>}</div><Link className="primary-button link-button" href={data.retention.nextAction.destination} onClick={() => trackProductEvent(retentionEvent(data.retention!.nextAction!), { plan: data.planOverview?.plan.type || "free", eventContext: data.retention!.nextAction!.returnReason })}>{data.retention.nextAction.label} <span>→</span></Link></div> : <div className="today-caught-up"><span aria-hidden="true">✓</span><div><b>{doneForToday ? "Your study queue is paused on this device." : "Important work is complete."}</b><p>{doneForToday ? "Nothing was deleted. Resume whenever you want." : "Buddy won’t invent extra work just to keep you here."}</p></div>{doneForToday ? <button className="secondary-button" type="button" onClick={resumeToday}>Resume Today</button> : <Link className="secondary-button link-button" href="/start?new=1">Study Something Else</Link>}</div>}
              <div className="today-signals" aria-label="Today's study summary">
                {data.retention.today.dueCards > 0 && <span><b>{data.retention.today.dueCards}</b> cards due</span>}
                {data.retention.today.totalTasks > 0 && <span><b>{Math.max(0, data.retention.today.totalTasks - data.retention.today.completedTasks)}</b> plan tasks remaining</span>}
                {data.retention.today.repeatedMistakes > 0 && <span aria-label="Mistakes to Fix"><b>{data.retention.today.repeatedMistakes}</b> repeated mistakes</span>}
                {data.retention.today.weakTopics > 0 && <span><b>{data.retention.today.weakTopics}</b> topics need review</span>}
                {!data.retention.today.dueCards && !data.retention.today.totalTasks && !data.retention.today.repeatedMistakes && !data.retention.today.weakTopics && <span><b>✓</b> No priority backlog</span>}
              </div>
              {data.retention.today.totalTasks > 0 && <div className="today-plan-progress"><div><b>Today’s Study Plan</b><span>{data.retention.today.completedTasks} of {data.retention.today.totalTasks} tasks complete</span></div><progress max={data.retention.today.totalTasks} value={data.retention.today.completedTasks}>{data.retention.today.completedTasks} of {data.retention.today.totalTasks}</progress><ul>{data.retention.today.tasks.slice(0, 4).map((task) => <li key={task.id} className={task.status}><span aria-label={task.status === "completed" ? "Completed" : task.status === "pending" ? "Pending" : task.status}>{task.status === "completed" ? "✓" : task.status === "pending" ? "○" : "—"}</span><b>{task.title}</b><small>{task.estimatedMinutes} min</small></li>)}</ul><Link className="text-link" href="/study-plan">View full plan</Link></div>}
              {data.retention.today.actualActivityCount > 0 && <div className="today-activity"><b>Actual activity today</b><span>{data.retention.today.reviewedCards > 0 ? `${data.retention.today.reviewedCards} cards reviewed` : ""}{data.retention.today.quizzesCompleted > 0 ? ` · ${data.retention.today.quizzesCompleted} quiz completed` : ""}{data.retention.today.adaptiveSessionsCompleted > 0 ? ` · ${data.retention.today.adaptiveSessionsCompleted} adaptive session` : ""}{data.retention.today.mistakesReviewed > 0 ? ` · ${data.retention.today.mistakesReviewed} mistakes reviewed` : ""}</span></div>}
              {!doneForToday && <button className="today-done-button" type="button" onClick={markDoneForToday}>Done for Today</button>}
            </section>}

            {data.retention?.continuation && data.retention.continuation.destination !== data.retention.nextAction?.destination && !continuationLater && <section className="continue-study-card" aria-labelledby="continue-study-heading"><div><span className="step-label">Continue Studying</span><h2 id="continue-study-heading">{data.retention.continuation.title}</h2><p>{data.retention.continuation.detail}</p></div><div><Link className="secondary-button link-button" href={data.retention.continuation.destination} onClick={() => trackProductEvent("continue_studying_clicked", { plan: data.planOverview?.plan.type || "free", eventContext: "unfinished_study" })}>{data.retention.continuation.label}</Link><button className="text-button" type="button" onClick={postponeContinuation}>Later</button></div></section>}
            <div className="progress-summary" aria-label="Study progress">
              <article><small>Study sets</small><b>{data.progress.totalStudySets}</b></article>
              <article><small>Lectures</small><b>{data.progress.totalLectures}</b></article>
              <article><small>Quiz attempts</small><b>{data.progress.totalAttempts}</b></article>
              <article><small>Average score</small><b>{data.progress.averageScore === null ? "—" : `${data.progress.averageScore}%`}</b></article>
              <article><small>Reviewed today</small><b>{data.review.reviewedToday}</b></article>
            </div>

            {data.learningInsights && <section className="dashboard-insights" aria-labelledby="dashboard-insights-heading">
              <div className="dashboard-insights-heading"><div><span className="step-label">Learning analytics</span><h2 id="dashboard-insights-heading">Learning Insights</h2><p>{data.learningInsights.overview.needsReview} topics need review · {data.learningInsights.overview.developing} developing · {data.learningInsights.overview.strong} strong</p></div><div className="welcome-actions"><Link className="secondary-button link-button" href="/study-plan">Create Study Plan</Link><Link className="primary-button link-button" href="/adaptive">Practice Weak Topics <span>→</span></Link><Link className="secondary-button link-button" href="/progress">View Insights</Link></div></div>
              {data.learningInsights.weakTopics.length ? <div className="dashboard-insight-topics">{data.learningInsights.weakTopics.map((topic) => <Link key={topic.key} href="/progress"><span><b>{topic.title}</b><small>{topic.explanation}</small></span><strong>{topic.score ?? "—"}</strong></Link>)}</div> : <p className="dashboard-insights-empty">{data.learningInsights.overview.topicsStudied ? "Nothing needs focused review right now. Keep practicing to strengthen the evidence." : "Complete a quiz or review flashcards to start seeing topic-level insights."}</p>}
            </section>}

            {data.planOverview && <section className="dashboard-usage-card retention-usage" aria-labelledby="dashboard-usage-heading">
              <div><span className={`account-plan-badge ${data.planOverview.plan.type}`}>{data.planOverview.plan.label}</span><h2 id="dashboard-usage-heading">Plan &amp; usage</h2><p>Today’s core reviews and saved study material remain available when an AI allowance is reached.</p></div>
              <div className="dashboard-usage-values"><span><b>{data.planOverview.usage.ai.remaining}</b> AI generations left</span><span><b>{data.planOverview.usage.tutor.remaining}</b> Ask Buddy replies left</span><span><b>{Math.floor(data.planOverview.usage.transcription.monthlyRemainingSeconds / 60)}</b> transcription min left</span></div>
              <Link className="secondary-button link-button" href="/pricing?source=account_page&returnTo=%2Fdashboard">{data.planOverview.plan.type === "pro" ? "Plan & Billing" : "View Plans"}</Link>
            </section>}

            {libraryItems.length === 0 ? (
              <section className="dashboard-empty">
                <span aria-hidden="true">✦</span><h2>Your study space is ready</h2><p>Create and save your first study set. It will appear here automatically.</p><Link className="primary-button link-button" href="/start?new=1">Create your first study set</Link>
              </section>
            ) : (
              <>
              <section className="library-controls" aria-label="Study set controls">
                <label className="search-control"><span className="visually-hidden">Search study sets</span><i aria-hidden="true">⌕</i><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search study sets…" />{query && <button type="button" onClick={() => setQuery("")} aria-label="Clear search">×</button>}</label>
                <div className="source-filters" role="group" aria-label="Filter by source">
                  {(["all", "pdf", "manual", "lecture"] as const).map((value) => <button type="button" key={value} className={sourceFilter === value ? "active" : ""} aria-pressed={sourceFilter === value} onClick={() => setSourceFilter(value)}>{value === "manual" ? "Notes" : value === "pdf" ? "PDF" : value === "lecture" ? "Lectures" : "All"}</button>)}
                </div>
                <label className="sort-control"><span>Sort</span><select value={sort} onChange={(event) => setSort(event.target.value as StudySetSort)}><option value="updated">Recently updated</option><option value="newest">Newest created</option><option value="oldest">Oldest created</option><option value="name-asc">Name A–Z</option><option value="name-desc">Name Z–A</option></select></label>
              </section>
              <div className="dashboard-columns">
                <section className="dashboard-section">
                  <div className="dashboard-section-heading"><div><span className="step-label">Library</span><h2>Study Sets &amp; Lectures</h2></div><small>{visibleSets.length} of {libraryItems.length}</small></div>
                  {visibleSets.length ? <div className="study-set-list">{visibleSets.map((set) => <StudySetCard key={set.id} set={set} signInPath={signInPath} onRenamed={(title, updatedAt) => renamed(set.id, title, updatedAt)} onDeleted={() => deleted(set.id)} />)}</div> : <div className="filtered-empty"><span aria-hidden="true">⌕</span><h3>No matching study sets</h3><p>{query.trim() ? `No study sets match “${query.trim()}”.` : "No study sets match the selected filters."}</p><button type="button" className="secondary-button" onClick={clearControls}>Clear filters</button></div>}
                </section>
                <section className="dashboard-section activity-section">
                  <div className="dashboard-section-heading"><div><span className="step-label">Progress</span><h2>Recent Quiz Activity</h2></div></div>
                  {data.recentAttempts.length ? <div className="attempt-list">{data.recentAttempts.map((attempt) => <AttemptRow key={attempt.id} attempt={attempt} />)}</div> : <div className="activity-empty"><b>No quiz attempts yet</b><p>Take a saved quiz and your scores will appear here.</p></div>}
                </section>
              </div>
              {controlsActive && visibleSets.length > 0 && <button type="button" className="clear-controls-button" onClick={clearControls}>Reset search, filters and sorting</button>}
              </>
            )}
          </>
        )}
      </section>
    </main>
  );
}
