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
import type { PlanOverview } from "../services/planPersistence";
import { loadPlanOverview } from "../services/planClient";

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
  const [planOverview, setPlanOverview] = useState<PlanOverview | null>(null);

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
    if (!data || onboarding?.isFirstTime) return;
    let active = true;
    void loadPlanOverview().then((value) => { if (active) setPlanOverview(value); }).catch(() => undefined);
    return () => { active = false; };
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

  return (
    <main className="app-shell dashboard-shell">
      <AppHeader user={user} signInPath={signInPath} signOutPath={signOutPath} active="dashboard" />
      <section className="dashboard-page">
        {onboarding?.isFirstTime ? <FirstTimeDashboard user={user} onboarding={onboarding} hasSession={hasSession} onDismiss={dismissOnboarding} onSavePreferences={savePreferences} /> : <header className="dashboard-welcome">
          <div><span className="step-label">Your study space</span><h1>Welcome back, {firstName(user)}.</h1><p>Pick up where you left off or turn something new into a study set.</p></div>
          <div className="welcome-actions">
            {hasSession && <Link className="secondary-button link-button" href="/">Continue session</Link>}
            <Link className="primary-button link-button" href="/?new=1">＋ New Study</Link>
            <Link className="secondary-button link-button" href="/lecture/new">● Record Lecture</Link>
            <Link className="secondary-button link-button" href="/study-plan">Study Plan</Link>
            <Link className="secondary-button link-button" href="/adaptive">Adaptive Practice</Link>
          </div>
        </header>}
        {notice && <div className="dashboard-notice" role="status"><span>✓</span>{notice}<button type="button" onClick={() => setNotice("")} aria-label="Dismiss message">×</button></div>}

        {!onboarding && !data && !error && <div className="dashboard-loading" role="status" aria-label="Loading dashboard"><i /><i /><i /></div>}
        {error && <div className="dashboard-error" role="alert"><b>Dashboard couldn’t load</b><p>{error}</p><button className="secondary-button" onClick={load}>Try again</button></div>}

        {data && !onboarding?.isFirstTime && (
          <>
            {planOverview && <section className="dashboard-usage-card" aria-labelledby="dashboard-usage-heading">
              <div><span className={`account-plan-badge ${planOverview.plan.type}`}>{planOverview.plan.label}</span><h2 id="dashboard-usage-heading">Your plan &amp; usage</h2><p>Saved materials and reviews stay available even when an AI allowance is reached.</p></div>
              <div className="dashboard-usage-values"><span><b>{planOverview.usage.ai.remaining}</b> AI generations left today</span><span><b>{planOverview.usage.tutor.remaining}</b> Ask Buddy replies left today</span><span><b>{Math.floor(planOverview.usage.transcription.monthlyRemainingSeconds / 60)}</b> transcription min left this month</span></div>
              <Link className="secondary-button link-button" href="/pricing?source=account_page&returnTo=%2Fdashboard">{planOverview.plan.type === "pro" ? "Plan & Billing" : "Upgrade to Pro"}</Link>
            </section>}
            <section className="daily-review-card dashboard-plan-card" aria-labelledby="dashboard-plan-heading">
              <div className="daily-review-icon" aria-hidden="true">✦</div>
              <div className="daily-review-copy"><span className="step-label">Personalized schedule</span><h2 id="dashboard-plan-heading">Today’s Study Plan</h2>{data.todayPlan ? <p><b>{data.todayPlan.totalTasks ? `${data.todayPlan.completedTasks} of ${data.todayPlan.totalTasks} tasks complete` : "Today is clear"}</b><span>{data.todayPlan.plannedMinutes} planned minutes · {data.todayPlan.title}</span></p> : <p><b>Turn your progress into a daily plan.</b><span>Buddy prioritizes due cards and weaker topics within your available time.</span></p>}</div>
              <Link className="primary-button link-button" href={data.todayPlan?.nextTask?.actionHref || "/study-plan"}>{data.todayPlan?.nextTask?.actionHref ? "Start Studying" : data.todayPlan ? "View Plan" : "Create Study Plan"} <span>→</span></Link>
            </section>
            <section className="daily-review-card" aria-labelledby="daily-review-heading">
              <div className="daily-review-icon" aria-hidden="true">↻</div>
              <div className="daily-review-copy">
                <span className="step-label">Daily practice</span>
                <h2 id="daily-review-heading">Today’s Review</h2>
                {data.review.sessionCardCount > 0 ? <p><b>{data.review.sessionCardCount} cards ready</b><span>{data.review.dueCount} due · {data.review.newAvailableCount} new{data.review.remainingDueCount > 0 ? ` · ${data.review.remainingDueCount} more due` : ""}</span></p> : <p><b>You’re caught up for today.</b><span>{data.review.reviewedToday ? `${data.review.reviewedToday} reviewed today` : "New and due cards will appear here."}</span></p>}
              </div>
              {data.review.sessionCardCount > 0 ? <Link className="primary-button link-button" href="/review">Start Review <span>→</span></Link> : <span className="daily-review-done">✓ Done for now</span>}
            </section>
            <section className="mistakes-dashboard-card" aria-labelledby="mistakes-dashboard-heading">
              <div><span className="step-label">Smart Review</span><h2 id="mistakes-dashboard-heading">Mistakes to Fix</h2><p>{data.mistakes?.unresolved ? <><b>{data.mistakes.unresolved} unresolved</b> · {data.mistakes.repeated} repeated concept{data.mistakes.repeated === 1 ? "" : "s"}</> : "No unresolved mistakes yet. Buddy will add them automatically as you practice."}</p></div>
              {data.mistakes?.top.length ? <ul>{data.mistakes.top.map((item) => <li key={item.id}><span><b>{item.topicTitle}</b><small>{item.prompt}</small></span>{item.mistakeCount > 1 && <em>{item.mistakeCount}×</em>}</li>)}</ul> : <span className="mistake-positive">✓ Keep going</span>}
              <Link className="primary-button link-button" href="/mistakes">{data.mistakes?.unresolved ? "Fix My Mistakes" : "Open Notebook"} <span>→</span></Link>
            </section>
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

            {libraryItems.length === 0 ? (
              <section className="dashboard-empty">
                <span aria-hidden="true">✦</span><h2>Your study space is ready</h2><p>Create and save your first study set. It will appear here automatically.</p><Link className="primary-button link-button" href="/?new=1">Create your first study set</Link>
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
