"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ChatGPTUser } from "../chatgpt-auth";
import type { SavedQuizAttempt, SavedStudySet } from "../services/dashboardTypes";
import { loadQuizAttemptRequest, loadStudySetRequest, PersistenceRequestError, saveQuizAttemptRequest } from "../services/studyPersistenceClient";
import { labelForDifficulty, labelForExamType, labelForSubject } from "../utils/generationSettings";
import { AppHeader } from "./AppHeader";
import { FlashcardScreen } from "./FlashcardScreen";
import { FlashcardExportMenu } from "./FlashcardExportMenu";
import { QuizScreen } from "./QuizScreen";
import { ResultsScreen } from "./ResultsScreen";
import { StudySetActions } from "./StudySetActions";
import { PublicShareControls } from "./PublicShareControls";
import { StudySetTutorPanel } from "./StudySetTutorPanel";

type Props = { studySetId: string; initialAttemptId: string | null; planTaskId?: string | null; user: ChatGPTUser; signInPath: string; signOutPath: string };
type Screen = "detail" | "flashcards" | "quiz" | "results";

function displayDate(value: string) {
  return new Intl.DateTimeFormat("en", { month: "long", day: "numeric", year: "numeric" }).format(new Date(value));
}

function sourcePreview(text: string) {
  const clean = text.trim().replace(/\s+/g, " ");
  return clean.length > 180 ? `${clean.slice(0, 177)}…` : clean;
}

function extractionLabel(method: SavedStudySet["studySet"]["extractionMethod"]) {
  if (method === "ocr") return "Scanned with OCR";
  if (method === "hybrid") return "Digital + OCR text";
  return method === "digital" ? "Digital PDF text" : null;
}

export function SavedStudySetApp({ studySetId, initialAttemptId, planTaskId = null, user, signInPath, signOutPath }: Props) {
  const [studySet, setStudySet] = useState<SavedStudySet | null>(null);
  const [history, setHistory] = useState<SavedQuizAttempt | null>(null);
  const [screen, setScreen] = useState<Screen>(initialAttemptId ? "results" : planTaskId ? "quiz" : "detail");
  const [answers, setAnswers] = useState<number[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [attemptMessage, setAttemptMessage] = useState("");
  const [attemptWarning, setAttemptWarning] = useState(false);
  const [quizRun, setQuizRun] = useState(0);
  const [managementNotice, setManagementNotice] = useState("");
  const submitted = useRef(false);

  const loadSet = useCallback(async () => {
    setLoading(true); setError("");
    try { setStudySet(await loadStudySetRequest(studySetId)); }
    catch (caught) {
      if (caught instanceof PersistenceRequestError && caught.status === 401) { window.location.assign(signInPath); return; }
      setError(caught instanceof Error ? caught.message : "We couldn't load this study set.");
    }
    finally { setLoading(false); }
  }, [signInPath, studySetId]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (!initialAttemptId) { void loadSet(); return; }
      setLoading(true); setError("");
      void loadQuizAttemptRequest(initialAttemptId)
        .then((saved) => { if (saved.attempt.studySetId !== studySetId) throw new Error("This quiz attempt does not belong to this study set."); setHistory(saved); setAnswers(saved.answers); })
        .catch((caught) => {
          if (caught instanceof PersistenceRequestError && caught.status === 401) { window.location.assign(signInPath); return; }
          setError(caught instanceof Error ? caught.message : "We couldn't load this quiz attempt.");
        })
        .finally(() => setLoading(false));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [initialAttemptId, loadSet, signInPath, studySetId]);

  function backToSet() {
    setHistory(null); setScreen("detail"); setAnswers([]); setAttemptMessage(""); setAttemptWarning(false);
    window.history.replaceState(null, "", `/study/${encodeURIComponent(studySetId)}`);
    if (!studySet) void loadSet();
  }

  function retryQuiz() {
    setHistory(null); setAnswers([]); setAttemptMessage(""); setAttemptWarning(false); submitted.current = false; setQuizRun((value) => value + 1); setScreen("quiz");
    window.history.replaceState(null, "", `/study/${encodeURIComponent(studySetId)}`);
    if (!studySet) void loadSet();
  }

  function completeQuiz(nextAnswers: number[]) {
    if (submitted.current) return;
    submitted.current = true;
    setAnswers(nextAnswers); setScreen("results"); setAttemptWarning(false); setAttemptMessage("Saving your quiz attempt…");
    void saveQuizAttemptRequest({ studySetId, clientAttemptKey: crypto.randomUUID(), answers: nextAnswers, planTaskId })
      .then(() => setAttemptMessage("Quiz attempt saved. Your dashboard is up to date."))
      .catch(() => { setAttemptWarning(true); setAttemptMessage("Your result is available, but we couldn't save this attempt."); });
  }

  const resultQuestions = history?.questions || studySet?.quiz || [];

  function renamed(title: string, updatedAt: string) {
    setStudySet((current) => current ? {
      ...current,
      studySet: { ...current.studySet, title, updatedAt },
      latestAttempt: current.latestAttempt ? { ...current.latestAttempt, studySetTitle: title } : null,
    } : current);
    setManagementNotice("Study set renamed.");
  }

  return (
    <main className="app-shell saved-set-shell">
      <AppHeader user={user} signInPath={signInPath} signOutPath={signOutPath} />
      {managementNotice && <div className="dashboard-notice detail-notice" role="status"><span>✓</span>{managementNotice}<button type="button" onClick={() => setManagementNotice("")} aria-label="Dismiss message">×</button></div>}
      {loading && <div className="saved-loading" role="status"><i /><b>Loading your saved study set…</b></div>}
      {error && <div className="dashboard-error saved-error" role="alert"><b>We couldn’t open this study set</b><p>{error}</p><div><button className="secondary-button" onClick={() => initialAttemptId ? window.location.assign(`/study/${encodeURIComponent(studySetId)}`) : void loadSet()}>Try again</button><a className="text-link" href="/dashboard">Back to dashboard</a></div></div>}

      {!loading && !error && screen === "detail" && studySet && (
        <section className="saved-detail">
          <a className="back-link" href="/dashboard">← Dashboard</a>
          <div className="saved-detail-card">
            <div className="saved-detail-heading"><span className={`source-icon ${studySet.studySet.sourceType}`} aria-hidden="true">{studySet.studySet.sourceType === "pdf" ? "PDF" : studySet.studySet.sourceType === "lecture" ? "●" : "Aa"}</span><div><span className="step-label">Saved study set</span><h1>{studySet.studySet.title}</h1><p>{studySet.studySet.sourceType === "pdf" ? studySet.studySet.sourceFileName || "PDF material" : studySet.studySet.sourceType === "lecture" ? studySet.studySet.sourceChapterId ? "Lecture chapter" : "Lecture transcript" : "Pasted notes"} · Saved {displayDate(studySet.studySet.createdAt)}</p></div></div>
            <div className="saved-stats"><span><b>{studySet.flashcards.length}</b> Flashcards</span><span><b>{studySet.quiz.length}</b> Quiz questions</span><span><b>{studySet.latestAttempt ? `${studySet.latestAttempt.percentage}%` : "—"}</b> Latest score</span></div>
            {(studySet.studySet.generationSettings || extractionLabel(studySet.studySet.extractionMethod)) && <div className="generation-metadata" aria-label="Study set metadata">{extractionLabel(studySet.studySet.extractionMethod) && <span>{extractionLabel(studySet.studySet.extractionMethod)}</span>}{studySet.studySet.generationSettings && <><span>{labelForDifficulty(studySet.studySet.generationSettings.difficulty)}</span><span>{labelForSubject(studySet.studySet.generationSettings)}</span><span>{labelForExamType(studySet.studySet.generationSettings.examType)}</span></>}</div>}
            {studySet.studySet.sourceText && <div className="source-preview"><small>Source preview</small><p>{sourcePreview(studySet.studySet.sourceText)}</p></div>}
            {studySet.studySet.sourceText && <StudySetTutorPanel studySetId={studySetId} sourceType={studySet.studySet.sourceType} signInPath={signInPath} />}
            <div className="saved-actions">
              {studySet.review.readyCount > 0 ? <a className="primary-button link-button" href={`/review?studySet=${encodeURIComponent(studySetId)}`}>Review Due Cards ({studySet.review.readyCount}) <span>→</span></a> : <button className="primary-button" disabled>No cards due right now</button>}
              <button className="secondary-button" disabled={!studySet.flashcards.length} onClick={() => setScreen("flashcards")}>Study All Flashcards</button>
              <button className="secondary-button" disabled={!studySet.quiz.length} onClick={retryQuiz}>Take quiz</button>
              <a className="secondary-button link-button" href={`/adaptive?scope=study_set&studySet=${encodeURIComponent(studySetId)}`}>Adaptive Practice</a>
              <FlashcardExportMenu title={studySet.studySet.title} flashcards={studySet.flashcards} />
              {studySet.latestAttempt && <a className="text-link" href={`/study/${encodeURIComponent(studySetId)}?attempt=${encodeURIComponent(studySet.latestAttempt.id)}`}>View latest result</a>}
            </div>
            <div className="detail-management"><span>Manage this study set</span><StudySetActions variant="buttons" studySetId={studySetId} title={studySet.studySet.title} signInPath={signInPath} onRenamed={renamed} onDeleted={() => window.location.assign("/dashboard?deleted=1")} /></div>
            {studySet.flashcards.length > 0 && <PublicShareControls studySetId={studySetId} title={studySet.studySet.title} signInPath={signInPath} />}
          </div>
        </section>
      )}

      {!loading && !error && screen === "flashcards" && studySet && <FlashcardScreen cards={studySet.flashcards} onStartOver={backToSet} startOverLabel="Back to set" />}
      {!loading && !error && screen === "quiz" && studySet && <QuizScreen key={quizRun} questions={studySet.quiz} onComplete={completeQuiz} onStartOver={backToSet} startOverLabel="Back to set" />}
      {!loading && !error && screen === "results" && resultQuestions.length > 0 && <ResultsScreen questions={resultQuestions} answers={answers} onRetry={retryQuiz} onNewNotes={() => window.location.assign(studySet?.studySet.lectureId ? `/lecture/${encodeURIComponent(studySet.studySet.lectureId)}` : "/start?new=1")} onBackToSet={backToSet} persistenceMessage={history ? `Completed ${displayDate(history.attempt.completedAt)} · ${history.attempt.score} of ${history.attempt.totalQuestions} correct` : attemptMessage} persistenceWarning={attemptWarning} />}
    </main>
  );
}
