"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { ChatGPTUser } from "../chatgpt-auth";
import type { SavedStudySet } from "../services/dashboardTypes";
import type { LectureStudyFocus, LectureStudyMaterialSummary } from "../services/lectureStudyTypes";
import { LECTURE_STUDY_FOCUSES } from "../services/lectureStudyTypes";
import { generateLectureStudyRequest, saveLectureChapterStudyRequest, saveLectureStudyRequest, TranscriptionRequestError } from "../services/lectureClient";
import { loadStudySetRequest, saveQuizAttemptRequest } from "../services/studyPersistenceClient";
import type { Flashcard, GenerationSettings, QuizQuestion, StudyMode } from "../types";
import { createDefaultGenerationSettings } from "../utils/generationSettings";
import { FlashcardScreen } from "./FlashcardScreen";
import { GenerationControls } from "./GenerationControls";
import { QuizScreen } from "./QuizScreen";
import { ResultsScreen } from "./ResultsScreen";
import { trackProductEvent } from "../utils/productAnalytics";

type Screen = "actions" | "loading" | "flashcards" | "quiz" | "results";
export type LectureStudyDraft = {
  flashcards: Flashcard[];
  quiz: QuizQuestion[];
  settings: GenerationSettings;
  focus: LectureStudyFocus;
  dirtyMode: StudyMode | null;
  source: "ai" | "smart-fallback";
};
type Props = {
  user: ChatGPTUser | null;
  transcript?: string;
  lectureId?: string;
  chapterId?: string;
  chapterTitle?: string;
  initialSummary?: LectureStudyMaterialSummary;
  preferredMode?: StudyMode;
  transcriptNeedsSave?: boolean;
  restored?: LectureStudyDraft | null;
  onDraftChange?: (draft: LectureStudyDraft | null) => void;
  onSignInToSave?: () => void;
  onSavedStudySet?: (studySet: SavedStudySet) => void;
};

const emptySummary: LectureStudyMaterialSummary = { studySetId: null, flashcardCount: 0, quizQuestionCount: 0, hasReviewHistory: false, quizAttemptCount: 0, focus: "balanced" };

export function LectureStudyPanel({ user, transcript, lectureId, chapterId, chapterTitle, initialSummary = emptySummary, preferredMode, transcriptNeedsSave = false, restored, onDraftChange, onSignInToSave, onSavedStudySet }: Props) {
  const [screen, setScreen] = useState<Screen>("actions");
  const [settings, setSettings] = useState<GenerationSettings>(restored?.settings || createDefaultGenerationSettings());
  const [focus, setFocus] = useState<LectureStudyFocus>(restored?.focus || initialSummary.focus);
  const [flashcards, setFlashcards] = useState<Flashcard[]>(restored?.flashcards || []);
  const [quiz, setQuiz] = useState<QuizQuestion[]>(restored?.quiz || []);
  const [answers, setAnswers] = useState<number[]>([]);
  const [dirtyMode, setDirtyMode] = useState<StudyMode | null>(restored?.dirtyMode || null);
  const [source, setSource] = useState<"ai" | "smart-fallback">(restored?.source || "smart-fallback");
  const [savedSet, setSavedSet] = useState<SavedStudySet | null>(null);
  const [studySetId, setStudySetId] = useState<string | null>(initialSummary.studySetId);
  const [status, setStatus] = useState<"idle" | "saving" | "saved">("idle");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [progress, setProgress] = useState({ current: 0, total: 1, combining: false, mode: "flashcards" as StudyMode });
  const [quizRun, setQuizRun] = useState(0);
  const [loadingSaved, setLoadingSaved] = useState(Boolean(initialSummary.studySetId));
  const saveKey = useRef(crypto.randomUUID());
  const generating = useRef(false);
  const submitted = useRef(false);

  useEffect(() => {
    if (!initialSummary.studySetId) return;
    let active = true;
    void loadStudySetRequest(initialSummary.studySetId).then((set) => {
      if (!active) return;
      setSavedSet(set); setStudySetId(set.studySet.id);
      if (!restored) { setFlashcards(set.flashcards); setQuiz(set.quiz); if (set.studySet.generationSettings) setSettings(set.studySet.generationSettings); }
    }).catch(() => { if (active) setError("Saved lecture study material couldn't load."); }).finally(() => { if (active) setLoadingSaved(false); });
    return () => { active = false; };
  }, [initialSummary.studySetId, restored]);

  useEffect(() => {
    onDraftChange?.((flashcards.length || quiz.length) ? { flashcards, quiz, settings, focus, dirtyMode, source } : null);
  }, [dirtyMode, flashcards, focus, onDraftChange, quiz, settings, source]);

  useEffect(() => {
    if (screen !== "loading") return;
    const timer = window.setInterval(() => setProgress((current) => current.combining ? current : current.current < current.total ? { ...current, current: current.current + 1 } : { ...current, combining: true }), 2_400);
    return () => window.clearInterval(timer);
  }, [screen]);

  const existingFlashcardCount = savedSet?.flashcards.length ?? initialSummary.flashcardCount;
  const existingQuizCount = savedSet?.quiz.length ?? initialSummary.quizQuestionCount;
  const hasReviewHistory = (savedSet?.review.totalReviewed || 0) > 0 || initialSummary.hasReviewHistory;
  const quizAttemptCount = savedSet?.quizAttemptCount ?? initialSummary.quizAttemptCount;
  const estimatedWords = useMemo(() => transcript?.trim().split(/\s+/).filter(Boolean).length || 0, [transcript]);

  async function generate(mode: StudyMode) {
    if (generating.current) return;
    if (transcriptNeedsSave) { setError("Save your transcript corrections before generating new study material."); return; }
    const existingCount = mode === "flashcards" ? existingFlashcardCount : existingQuizCount;
    if (existingCount) {
      const warning = mode === "flashcards" && hasReviewHistory
        ? "Regenerating will prepare a replacement deck. Saving it may reset review progress for these lecture flashcards. Continue?"
        : mode === "quiz" && quizAttemptCount
          ? "Regenerating will prepare a replacement quiz. Saving it may reset existing lecture quiz history. Continue?"
          : `Regenerating will prepare replacement lecture ${mode}. Existing saved content stays unchanged until the new version succeeds and you save it. Continue?`;
      if (!window.confirm(warning)) return;
    }
    generating.current = true; setError(""); setMessage(""); setStatus("idle");
    trackProductEvent("first_generation_started", { sourceType: "lecture", studyMode: mode });
    const requested = mode === "flashcards" ? settings.flashcardCount : settings.quizQuestionCount;
    const estimatedChunks = Math.max(1, Math.ceil((lectureId ? Math.max(estimatedWords, 1800) : estimatedWords) / 1800));
    setProgress({ current: 1, total: Math.min(estimatedChunks, requested), combining: false, mode }); setScreen("loading");
    try {
      const result = await generateLectureStudyRequest({ ...(lectureId ? { lectureId, ...(chapterId ? { chapterId } : { transcript }) } : { transcript }), mode, focus, generationSettings: settings, generationRequestId: crypto.randomUUID() });
      setProgress({ current: result.chunkCount, total: result.chunkCount, combining: true, mode });
      setSource(result.source); setDirtyMode(mode); setStatus("idle");
      trackProductEvent("first_generation_completed", { sourceType: "lecture", studyMode: mode });
      trackProductEvent("first_value_reached", { sourceType: "lecture", studyMode: mode });
      if (mode === "flashcards") { setFlashcards(result.items as Flashcard[]); setScreen("flashcards"); }
      else { setQuiz(result.items as QuizQuestion[]); setAnswers([]); submitted.current = false; setQuizRun((value) => value + 1); setScreen("quiz"); }
    } catch (caught) {
      setScreen("actions");
      setError(caught instanceof TranscriptionRequestError ? caught.message : "We couldn't generate grounded study material. Existing saved content is unchanged.");
    } finally { generating.current = false; }
  }

  async function persist(mode: StudyMode) {
    if (!user) { onSignInToSave?.(); throw new Error("Sign in required."); }
    if (!lectureId) { setError("Save the lecture transcript first, then save this study material."); throw new Error("Save lecture first."); }
    setStatus("saving"); setMessage("Saving securely…"); setError("");
    try {
      const payload = { clientSaveKey: saveKey.current, contentType: mode, focus, flashcards: mode === "flashcards" ? flashcards : [], quiz: mode === "quiz" ? quiz : [], generationSettings: settings, replaceConfirmed: mode === "flashcards" ? existingFlashcardCount > 0 : existingQuizCount > 0 };
      const result = chapterId ? await saveLectureChapterStudyRequest(lectureId, chapterId, payload) : await saveLectureStudyRequest(lectureId, payload);
      setSavedSet(result.studySet); setStudySetId(result.studySetId); setDirtyMode(null); setStatus("saved"); setMessage(`${mode === "flashcards" ? "Flashcards" : "Quiz"} saved to this lecture.`); onSavedStudySet?.(result.studySet);
      return result.studySetId;
    } catch (caught) {
      setStatus("idle"); setMessage(""); setError(caught instanceof Error ? caught.message : "We couldn't save this study material."); throw caught;
    }
  }

  function savePanel(mode: StudyMode) {
    if (dirtyMode !== mode) return null;
    return <div className="lecture-study-save"><button type="button" className="primary-button" disabled={status === "saving"} onClick={() => void persist(mode).catch(() => undefined)}>{status === "saving" ? "Saving…" : status === "saved" ? "✓ Saved" : user ? `Save lecture ${mode}` : "Sign in to save this study set"}</button>{mode === "flashcards" && existingFlashcardCount > 0 && <small>{hasReviewHistory ? "Saving this replacement resets current review progress." : "Saving replaces the current lecture flashcards."}</small>}{mode === "quiz" && existingQuizCount > 0 && <small>{quizAttemptCount ? "Saving this replacement resets existing quiz attempts." : "Saving replaces the current lecture quiz."}</small>}{message && <span role="status">{message}</span>}</div>;
  }

  function completeQuiz(nextAnswers: number[]) {
    if (submitted.current) return;
    submitted.current = true; setAnswers(nextAnswers); setScreen("results"); setMessage(user ? "Saving your quiz attempt…" : "Sign in to save quiz attempts.");
    trackProductEvent("first_study_session_completed", { sourceType: "lecture", studyMode: "quiz" });
    if (!user) return;
    const idPromise = dirtyMode === "quiz" ? persist("quiz") : studySetId ? Promise.resolve(studySetId) : Promise.reject(new Error("Save the lecture quiz first."));
    void idPromise.then((id) => saveQuizAttemptRequest({ studySetId: id, clientAttemptKey: crypto.randomUUID(), answers: nextAnswers }))
      .then(() => setMessage("Quiz attempt saved."))
      .catch(() => setMessage("Your result is available, but the attempt couldn't be saved."));
  }

  function back() { setScreen("actions"); setAnswers([]); setError(""); setMessage(""); submitted.current = false; }
  function retryQuiz() { setAnswers([]); setQuizRun((value) => value + 1); submitted.current = false; setMessage(""); setScreen("quiz"); }

  if (screen === "loading") return <section className="lecture-study-card lecture-study-loading" aria-live="polite"><div className="loader-orbit"><span>✦</span></div><span className="step-label">Buddy AI is thinking</span><h2>{progress.combining ? "Combining your study material…" : progress.mode === "flashcards" ? `Creating flashcards from section ${progress.current} of ${progress.total}…` : `Creating quiz questions from section ${progress.current} of ${progress.total}…`}</h2><p>{progress.combining ? "Removing duplicates and balancing coverage across the lecture." : "Lecture sections are processed one at a time."}</p><div className="loading-progress"><i style={{ width: `${progress.combining ? 100 : Math.max(5, (progress.current - 1) / progress.total * 100)}%` }} /></div></section>;

  if (screen === "flashcards" && flashcards.length) return <div className="lecture-study-experience"><FlashcardScreen cards={flashcards} onStartOver={back} startOverLabel="Back to lecture study" savePanel={savePanel("flashcards")} /></div>;
  if (screen === "quiz" && quiz.length) return <div className="lecture-study-experience"><QuizScreen key={quizRun} questions={quiz} onComplete={completeQuiz} onStartOver={back} startOverLabel="Back to lecture study" savePanel={savePanel("quiz")} /></div>;
  if (screen === "results" && quiz.length) return <div className="lecture-study-experience"><ResultsScreen questions={quiz} answers={answers} onRetry={retryQuiz} onNewNotes={back} onBackToSet={back} persistenceMessage={message} persistenceWarning={/couldn't|first/i.test(message)} /></div>;

  return <section id="lecture-study-tools" className="lecture-study-card" aria-labelledby={`lecture-study-heading-${preferredMode || "all"}`}>
    <div className="lecture-study-heading"><div><span className="step-label">{chapterId ? "Chapter study" : "Lecture study"}</span><h2 id={`lecture-study-heading-${preferredMode || "all"}`}>{chapterId ? `Study ${chapterTitle || "this chapter"}` : "Practice directly from this transcript"}</h2><p>{chapterId ? "Questions are grounded only in this chapter’s transcript range." : "Uses the edited transcript as factual source. AI Notes can organize coverage but never replace transcript grounding."}</p></div><span className="study-source-badge">{source === "ai" ? "✦ AI generation" : "✦ Grounded smart mode"}</span></div>
    <GenerationControls settings={settings} isLargePdf largeContentKind="lecture" onChange={(value) => { setSettings(value); setStatus("idle"); }} />
    <label className="lecture-focus-control"><span>Focus</span><select value={focus} onChange={(event) => setFocus(event.target.value as LectureStudyFocus)}>{LECTURE_STUDY_FOCUSES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select><small>Balanced covers the whole lecture; focused modes change priority without adding outside knowledge.</small></label>
    {error && <div className="lecture-error" role="alert"><b>Study material needs attention</b><p>{error}</p></div>}
    {loadingSaved && <p className="lecture-study-loading-inline" role="status">Loading saved lecture study material…</p>}
    <div className="lecture-study-actions">
      {(!preferredMode || preferredMode === "flashcards") && <><button type="button" className="primary-button" disabled={loadingSaved} onClick={() => flashcards.length ? setScreen("flashcards") : void generate("flashcards")}>{flashcards.length ? `${dirtyMode === "flashcards" ? "Study Generated Flashcards" : "Study Flashcards"} (${flashcards.length})` : "Generate Flashcards"}</button>{(existingFlashcardCount > 0 || dirtyMode === "flashcards") && <button type="button" className="secondary-button" disabled={loadingSaved} onClick={() => void generate("flashcards")}>Regenerate flashcards</button>}</>}
      {(!preferredMode || preferredMode === "quiz") && <><button type="button" className="primary-button" disabled={loadingSaved} onClick={() => quiz.length ? setScreen("quiz") : void generate("quiz")}>{quiz.length ? `${dirtyMode === "quiz" ? "Take Generated Quiz" : "Take Quiz"} (${quiz.length})` : "Generate Quiz"}</button>{(existingQuizCount > 0 || dirtyMode === "quiz") && <button type="button" className="secondary-button" disabled={loadingSaved} onClick={() => void generate("quiz")}>Regenerate quiz</button>}</>}
      {studySetId && <a className="text-link" href={`/study/${encodeURIComponent(studySetId)}`}>Open full saved study set →</a>}
    </div>
    {!user && <p className="guest-transcript-note">Guest-generated flashcards and quizzes stay only in this tab. Sign in to save.</p>}
  </section>;
}
