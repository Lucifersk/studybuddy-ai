"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type { ChatGPTUser } from "../chatgpt-auth";
import type { Difficulty, QuizQuestion } from "../types";
import type { AdaptiveCandidate, AdaptiveFeedback, AdaptivePerformance, AdaptiveQuestion, AdaptiveScopeType, AdaptiveSessionResponse, AdaptiveSummary } from "../services/adaptivePracticeTypes";
import { chooseAdaptiveQuestion, nextAdaptiveDifficulty, startingDifficulty } from "../utils/adaptiveSelection";
import { AppHeader } from "./AppHeader";
import type { PlanOverview } from "../services/planPersistence";
import { loadPlanOverview } from "../services/planClient";
import { trackProductEvent } from "../utils/productAnalytics";
import { PostStudyNextAction } from "./PostStudyNextAction";

const GUEST_KEY = "buddy-ai:adaptive-guest";
type GuestPayload = { title: string; quiz: QuizQuestion[]; difficulty?: Difficulty };
type View = "setup" | "loading" | "question" | "summary";

function labelDifficulty(value: Difficulty) { return value.charAt(0).toUpperCase() + value.slice(1); }
function parseGuestPayload(): GuestPayload | null {
  try {
    const value = JSON.parse(window.sessionStorage.getItem(GUEST_KEY) || "null") as GuestPayload | null;
    if (!value || !Array.isArray(value.quiz) || !value.quiz.length) return null;
    return value;
  } catch { return null; }
}
function querySetup() {
  const params = new URL(window.location.href).searchParams;
  const scope = params.get("scope");
  return { scopeType: (scope === "study_set" || scope === "lecture" || scope === "chapter" || scope === "mixed" ? scope : "weak_topics") as AdaptiveScopeType, studySetId: params.get("studySet"), lectureId: params.get("lecture"), chapterId: params.get("chapter"), topicKey: params.get("topicKey"), planTaskId: params.get("planTask") };
}
function guestCandidate(question: QuizQuestion, index: number, difficulty: Difficulty, title: string): AdaptiveCandidate {
  return { id: `guest-${index}`, topicKey: "guest:current", topicTitle: title, difficulty, question: question.question, options: question.options, correctIndex: question.correctIndex, explanation: `The study material supports “${question.options[question.correctIndex]}” as the correct answer.`, hint: "Look for the statement that most directly connects the key terms.", studySetId: null, lectureId: null, chapterId: null, usedCount: 0, lastUsedAt: null, masteryStatus: "insufficient_data", unresolvedMistakeCount: 0 };
}
function guestSummary(events: AdaptivePerformance[], bank: AdaptiveCandidate[]): AdaptiveSummary {
  const correct = events.filter((event) => event.result === "correct").length;
  const incorrect = events.filter((event) => event.result === "incorrect").length;
  const skipped = events.filter((event) => event.result === "skipped").length;
  return { attempted: events.length, correct, incorrect, skipped, accuracy: correct + incorrect ? Math.round(100 * correct / (correct + incorrect)) : null, topics: [{ key: "guest:current", title: bank[0]?.topicTitle || "Current study set", correct, incorrect, skipped, state: incorrect > correct ? "Needs More Practice" : correct >= 2 ? "Improving" : "Practiced" }], mistakes: events.filter((event) => event.result !== "correct").map((event) => { const question = bank.find((item) => item.id === event.questionId)!; return { question: question.question, options: question.options, selectedIndex: null, correctIndex: question.correctIndex, explanation: question.explanation, result: event.result as "incorrect" | "skipped", topicTitle: question.topicTitle, difficulty: event.difficulty }; }) };
}

export function AdaptivePracticeApp({ user, signInPath, signOutPath }: { user: ChatGPTUser | null; signInPath: string; signOutPath: string }) {
  const [view, setView] = useState<View>("setup");
  const [scope, setScope] = useState<ReturnType<typeof querySetup> | null>(null);
  const [target, setTarget] = useState(10);
  const [response, setResponse] = useState<AdaptiveSessionResponse | null>(null);
  const [question, setQuestion] = useState<AdaptiveQuestion | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [hintUsed, setHintUsed] = useState(false);
  const [feedback, setFeedback] = useState<AdaptiveFeedback | null>(null);
  const [pending, setPending] = useState<AdaptiveSessionResponse | null>(null);
  const [error, setError] = useState("");
  const [guest, setGuest] = useState<GuestPayload | null>(null);
  const [guestEvents, setGuestEvents] = useState<AdaptivePerformance[]>([]);
  const [guestDifficulty, setGuestDifficulty] = useState<Difficulty>("medium");
  const [reviewMistakes, setReviewMistakes] = useState(false);
  const [planOverview, setPlanOverview] = useState<PlanOverview | null>(null);
  const [planLimitReached, setPlanLimitReached] = useState(false);

  useEffect(() => { const timer = window.setTimeout(() => { setScope(querySetup()); setGuest(parseGuestPayload()); }, 0); void loadPlanOverview().then(setPlanOverview).catch(() => undefined); return () => window.clearTimeout(timer); }, [user]);
  useEffect(() => { if (hintUsed) trackProductEvent("adaptive_hint_used", { scopeType: response?.session.scopeType === "weak_topics" || response?.session.scopeType === "mixed" ? "general" : response?.session.scopeType, feature: "adaptive_practice" }); }, [hintUsed, response?.session.scopeType]);
  const guestBank = useMemo(() => guest ? guest.quiz.map((item, index) => guestCandidate(item, index, guest.difficulty || "medium", guest.title || "Current study set")) : [], [guest]);

  async function start() {
    setError(""); setFeedback(null); setSelected(null); setHintUsed(false); setReviewMistakes(false); setView("loading");
    trackProductEvent("adaptive_practice_started", { scopeType: scope?.scopeType === "weak_topics" || scope?.scopeType === "mixed" ? "general" : scope?.scopeType, questionCountBucket: target <= 5 ? "1_5" : target <= 10 ? "6_10" : target <= 20 ? "11_20" : "21_plus", feature: "adaptive_practice" });
    if (!user) {
      if (!guestBank.length) { setError("Create a quiz first, then choose Adaptive Practice."); setView("setup"); return; }
      try {
        const allowance = await fetch("/api/usage/adaptive", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ clientRequestId: crypto.randomUUID() }) });
        const body = await allowance.json().catch(() => ({})) as { usage?: PlanOverview["usage"]["adaptive"]; message?: string; error?: string; code?: string };
        if (!allowance.ok || !body.usage) {
          if (body.code === "adaptive_usage_limit_reached" || body.error === "adaptive_usage_limit_reached") {
            setPlanLimitReached(true);
            trackProductEvent("limit_reached", { plan: "guest", eventContext: "adaptive_limit" });
          }
          throw new Error(body.message || body.error || "Adaptive practice couldn't start.");
        }
        setPlanOverview((current) => current ? { ...current, usage: { ...current.usage, adaptive: body.usage! } } : current);
      } catch (caught) { setError(caught instanceof Error ? caught.message : "Adaptive practice couldn't start."); setView("setup"); return; }
      const difficulty = startingDifficulty("insufficient_data"); const next = chooseAdaptiveQuestion(guestBank, difficulty, []);
      setGuestDifficulty(difficulty); setGuestEvents([]); setQuestion(next); setResponse({ session: { id: "guest", scopeType: "study_set", targetQuestionCount: target, answeredCount: 0, startingDifficulty: difficulty, currentDifficulty: difficulty, completed: false, planTaskId: null }, question: next }); setView("question"); return;
    }
    if (!scope) return;
    try {
      const request = await fetch("/api/adaptive/sessions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...scope, targetQuestionCount: target, generationRequestId: crypto.randomUUID() }) });
      const body = await request.json() as AdaptiveSessionResponse & { error?: string; message?: string; code?: string };
      if (!request.ok) {
        if (body.code === "adaptive_usage_limit_reached" || body.error === "adaptive_usage_limit_reached") {
          setPlanLimitReached(true);
          trackProductEvent("limit_reached", { plan: planOverview?.plan.type || "free", eventContext: "adaptive_limit" });
        }
        throw new Error(body.message || body.error || "Adaptive practice couldn't start.");
      }
      setResponse(body); setQuestion(body.question); setView(body.session.completed ? "summary" : "question");
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Adaptive practice couldn't start."); setView("setup"); }
  }

  async function answer(skipped = false) {
    if (!question || feedback || (!skipped && selected === null)) return;
    setError("");
    if (!user) {
      const bankQuestion = guestBank.find((item) => item.id === question.id)!;
      const result = skipped ? "skipped" : selected === bankQuestion.correctIndex ? "correct" : "incorrect";
      const event: AdaptivePerformance = { questionId: question.id, topicKey: question.topicKey, difficulty: guestDifficulty, result, hintUsed };
      const events = [...guestEvents, event]; const nextDifficulty = nextAdaptiveDifficulty(guestDifficulty, events);
      setGuestEvents(events); setGuestDifficulty(nextDifficulty); setFeedback({ result, correctIndex: bankQuestion.correctIndex, correctAnswer: bankQuestion.options[bankQuestion.correctIndex], explanation: bankQuestion.explanation, hintUsed });
      if (events.length >= target) setPending({ session: { ...response!.session, answeredCount: events.length, currentDifficulty: nextDifficulty, completed: true }, question: null, summary: guestSummary(events, guestBank) });
      else setPending({ session: { ...response!.session, answeredCount: events.length, currentDifficulty: nextDifficulty, completed: false }, question: chooseAdaptiveQuestion(guestBank, nextDifficulty, events) });
      return;
    }
    try {
      const request = await fetch(`/api/adaptive/sessions/${encodeURIComponent(response!.session.id)}/answers`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ questionId: question.id, clientAnswerKey: crypto.randomUUID(), selectedIndex: selected, skipped, hintUsed }) });
      const body = await request.json() as AdaptiveSessionResponse & { error?: string };
      if (!request.ok) throw new Error(body.error || "Your answer couldn't be saved.");
      setFeedback(body.feedback || null); setPending(body);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Your answer couldn't be saved."); }
  }

  function next() {
    if (!pending) return;
    setResponse(pending); setPending(null); setFeedback(null); setSelected(null); setHintUsed(false); setQuestion(pending.question);
    if (pending.session.completed) setView("summary");
  }

  const summary = response?.summary;
  return <main className="app-shell adaptive-shell">
    <AppHeader user={user} signInPath={signInPath} signOutPath={signOutPath} active={user ? "progress" : "home"} />
    <section className="adaptive-page">
      {view === "setup" && <section className="adaptive-setup" aria-labelledby="adaptive-heading"><span className="step-label">Personalized practice</span><h1 id="adaptive-heading">Adaptive Practice</h1><p>Buddy changes question difficulty and topic order from your recent answers—without changing the standard quiz.</p>
        {!user && !guest && <div className="adaptive-callout"><b>Start from a generated quiz</b><p>Create study material in the Buddy AI workspace, then open Adaptive Practice for a temporary private session.</p><Link className="primary-button link-button" href="/start">Create a quiz</Link></div>}
        {user && scope?.scopeType === "weak_topics" && <div className="adaptive-callout"><b>Practice weak topics</b><p>Buddy will prioritize Needs Review and Developing topics, then balance coverage and recent exposure.</p></div>}
        {(user || guest) && <>{user && scope && <label className="adaptive-count"><span>Practice scope</span><select value={scope.scopeType} onChange={(event) => setScope({ ...scope, scopeType: event.target.value as AdaptiveScopeType })}><option value="weak_topics">Weak Topics</option>{scope.studySetId && <option value="study_set">Current Study Set</option>}{scope.lectureId && <option value="lecture">Current Lecture</option>}{scope.chapterId && <option value="chapter">Current Chapter</option>}<option value="mixed">Mixed Review</option></select></label>}<label className="adaptive-count"><span>Session length</span><select value={target} onChange={(event) => setTarget(Number(event.target.value))}>{[5, 10, 15, 20, 30].map((count) => <option key={count} value={count}>{count} questions</option>)}</select></label>{planOverview && <p className="adaptive-allowance">{planOverview.usage.adaptive.remaining} of {planOverview.usage.adaptive.limit} Adaptive sessions left today</p>}<button type="button" className="primary-button adaptive-start" disabled={planLimitReached || Boolean(planOverview?.usage.adaptive.limitReached)} onClick={() => void start()}>Start Adaptive Practice</button></>}
        {error && <p className="adaptive-error" role="alert">{error}</p>}
        {(planLimitReached || planOverview?.usage.adaptive.limitReached) && <p className="adaptive-limit-note">Your existing quizzes and saved material remain available. <Link href="/pricing?source=adaptive_limit&returnTo=%2Fadaptive" onClick={() => trackProductEvent("upgrade_cta_clicked", { plan: planOverview?.plan.type || "free", eventContext: "adaptive_limit" })}>View Pro</Link></p>}
      </section>}
      {view === "loading" && <section className="adaptive-loading" role="status"><span>✦</span><h1>Preparing your best next question…</h1><p>Buddy is balancing difficulty, weak areas, and recent exposure.</p></section>}
      {view === "question" && question && response && <section className="adaptive-workspace">
        <header className="adaptive-progress"><div><span>{question.topicTitle}</span><b>{labelDifficulty(response.session.currentDifficulty)}</b></div><p>Question {Math.min(response.session.answeredCount + 1, response.session.targetQuestionCount)} of {response.session.targetQuestionCount}</p><progress max={response.session.targetQuestionCount} value={response.session.answeredCount} /></header>
        <article className="adaptive-question-card" aria-labelledby="adaptive-question"><span className={`difficulty-pill ${response.session.currentDifficulty}`}>{labelDifficulty(response.session.currentDifficulty)}</span><h1 id="adaptive-question">{question.question}</h1>
          <fieldset disabled={Boolean(feedback)}><legend className="visually-hidden">Choose one answer</legend>{question.options.map((option, index) => <label key={`${question.id}-${index}`} className={`adaptive-option ${selected === index ? "selected" : ""} ${feedback && index === feedback.correctIndex ? "correct" : ""} ${feedback && selected === index && feedback.result === "incorrect" ? "incorrect" : ""}`}><input type="radio" name="adaptive-answer" checked={selected === index} onChange={() => setSelected(index)} /><span>{String.fromCharCode(65 + index)}</span><b>{option}</b></label>)}</fieldset>
          {!feedback && <><div className="adaptive-support"><button type="button" className="text-button" onClick={() => setHintUsed(true)} disabled={hintUsed}>{hintUsed ? "Hint shown" : "Show hint"}</button><button type="button" className="text-button" onClick={() => void answer(true)}>Skip question</button></div>{hintUsed && <p className="adaptive-hint" role="status"><b>Hint:</b> {question.hint}</p>}<button type="button" className="primary-button adaptive-submit" disabled={selected === null} onClick={() => void answer(false)}>Check answer</button></>}
          {feedback && <div className={`adaptive-feedback ${feedback.result}`} aria-live="polite"><b>{feedback.result === "correct" ? "Correct" : feedback.result === "skipped" ? "Skipped" : "Not quite"}</b>{feedback.result !== "correct" && <p><b>Correct answer:</b> {feedback.correctAnswer}</p>}<p>{feedback.explanation}</p>{feedback.hintUsed && <small>Hint-assisted answers count as lighter evidence.</small>}<div className="adaptive-feedback-actions"><button type="button" className="primary-button" onClick={next}>{pending?.session.completed ? "See session summary" : "Next question"}</button>{feedback.result !== "correct" && question.lectureId && <Link className="secondary-button link-button" href={`/lecture/${encodeURIComponent(question.lectureId)}?tab=tutor&topic=${encodeURIComponent(question.topicTitle)}&question=${encodeURIComponent(question.question)}`}>Ask Buddy to explain</Link>}</div></div>}
          {error && <p className="adaptive-error" role="alert">{error}</p>}
        </article>
      </section>}
      {view === "summary" && summary && <section className="adaptive-summary"><span className="step-label">Session complete</span><h1>Practice summary</h1><div className="adaptive-score"><strong>{summary.accuracy === null ? "—" : `${summary.accuracy}%`}</strong><p>{summary.correct} correct · {summary.incorrect} incorrect · {summary.skipped} skipped</p></div><div className="adaptive-topic-results">{summary.topics.map((topic) => <article key={topic.key}><b>{topic.title}</b><span>{topic.state}</span><small>{topic.correct} correct · {topic.incorrect + topic.skipped} revisit</small></article>)}</div><div className="adaptive-summary-actions"><button type="button" className="primary-button" onClick={() => { setView("setup"); setResponse(null); setQuestion(null); }}>Practice again</button>{summary.mistakes.length > 0 && <button type="button" className="secondary-button" onClick={() => setReviewMistakes((value) => !value)}>{reviewMistakes ? "Hide mistakes" : "Review mistakes"}</button>}{response?.session.planTaskId && <Link className="secondary-button link-button" href="/study-plan">Back to Study Plan</Link>}<Link className="secondary-button link-button" href={user ? "/dashboard" : "/"}>Finish</Link></div>{user && <PostStudyNextAction completedMessage={`${summary.attempted} adaptive questions completed`} />}{reviewMistakes && <div className="adaptive-mistakes">{summary.mistakes.map((mistake, index) => <article key={`${mistake.question}-${index}`}><span>{mistake.result === "skipped" ? "Skipped" : "Incorrect"} · {labelDifficulty(mistake.difficulty)}</span><h2>{mistake.question}</h2><p><b>Correct answer:</b> {mistake.options[mistake.correctIndex]}</p><p>{mistake.explanation}</p></article>)}</div>}</section>}
    </section>
  </main>;
}
