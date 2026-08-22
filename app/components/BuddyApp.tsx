"use client";

import { useEffect, useRef, useState } from "react";
import type { ChatGPTUser } from "../chatgpt-auth";
import type { ExtractedPdf, Flashcard, GenerationResult, MaterialSource, PageRange, PdfProcessingProgress, PdfStudyMode, QuizQuestion, StudyMode } from "../types";
import { generateStudyMaterial } from "../utils/aiClient";
import { mergeFlashcardGroups, mergeQuizGroups } from "../utils/deduplicateQuestions";
import { chunkPdfPages, getSelectedPdfPages } from "../utils/pdfChunker";
import { PdfChunkProcessingError, processPdfChunksSequentially } from "../utils/processPdfChunks";
import { countWords, MANUAL_WORD_LIMIT } from "../utils/studyMaterial";
import { AuthNav } from "./AuthNav";
import { FlashcardScreen } from "./FlashcardScreen";
import { InputScreen } from "./InputScreen";
import { LoadingScreen } from "./LoadingScreen";
import { QuizScreen } from "./QuizScreen";
import { ResultsScreen } from "./ResultsScreen";

type Screen = "input" | "loading" | "flashcards" | "quiz" | "results";
type GenerationCache = { key: string; results: GenerationResult[] };
type Props = { user: ChatGPTUser | null; signInPath: string; signOutPath: string };

type StudySessionSnapshot = {
  version: 1;
  screen: Exclude<Screen, "loading">;
  notes: string;
  sourceType: MaterialSource;
  pdfData: ExtractedPdf | null;
  pdfStudyMode: PdfStudyMode;
  pageRange: PageRange;
  mode: StudyMode;
  flashcards: Flashcard[];
  quiz: QuizQuestion[];
  answers: number[];
  attempt: number;
  source: "ai" | "smart-fallback";
};

const AUTH_STUDY_SESSION_KEY = "buddy-ai:auth-redirect-study-session";
const SCREENS = new Set<StudySessionSnapshot["screen"]>(["input", "flashcards", "quiz", "results"]);

function parseStudySession(raw: string): StudySessionSnapshot | null {
  try {
    const value = JSON.parse(raw) as Partial<StudySessionSnapshot>;
    if (value.version !== 1 || !value.screen || !SCREENS.has(value.screen)) return null;
    if (typeof value.notes !== "string" || !Array.isArray(value.flashcards) || !Array.isArray(value.quiz) || !Array.isArray(value.answers)) return null;
    if (value.sourceType !== "manual" && value.sourceType !== "pdf") return null;
    if (value.pdfStudyMode !== "complete" && value.pdfStudyMode !== "selected" && value.pdfStudyMode !== "first-2000") return null;
    if (!value.pageRange || !Number.isInteger(value.pageRange.start) || !Number.isInteger(value.pageRange.end)) return null;
    if (value.mode !== "flashcards" && value.mode !== "quiz") return null;
    if (value.source !== "ai" && value.source !== "smart-fallback") return null;
    return value as StudySessionSnapshot;
  } catch {
    return null;
  }
}

export function BuddyApp({ user, signInPath, signOutPath }: Props) {
  const [screen, setScreen] = useState<Screen>("input");
  const [notes, setNotes] = useState("");
  const [sourceType, setSourceType] = useState<MaterialSource>("manual");
  const [pdfData, setPdfData] = useState<ExtractedPdf | null>(null);
  const [pdfStudyMode, setPdfStudyMode] = useState<PdfStudyMode>("complete");
  const [pageRange, setPageRange] = useState<PageRange>({ start: 1, end: 1 });
  const [processingProgress, setProcessingProgress] = useState<PdfProcessingProgress | null>(null);
  const [mode, setMode] = useState<StudyMode>("flashcards");
  const [flashcards, setFlashcards] = useState<Flashcard[]>([]);
  const [quiz, setQuiz] = useState<QuizQuestion[]>([]);
  const [answers, setAnswers] = useState<number[]>([]);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [source, setSource] = useState<"ai" | "smart-fallback">("smart-fallback");
  const generationCache = useRef<GenerationCache | null>(null);

  useEffect(() => {
    const raw = window.sessionStorage.getItem(AUTH_STUDY_SESSION_KEY);
    window.sessionStorage.removeItem(AUTH_STUDY_SESSION_KEY);
    if (!raw) return;
    const saved = parseStudySession(raw);
    if (!saved) return;

    const restoreTimer = window.setTimeout(() => {
      setScreen(saved.screen);
      setNotes(saved.notes);
      setSourceType(saved.sourceType);
      setPdfData(saved.pdfData);
      setPdfStudyMode(saved.pdfStudyMode);
      setPageRange(saved.pageRange);
      setMode(saved.mode);
      setFlashcards(saved.flashcards);
      setQuiz(saved.quiz);
      setAnswers(saved.answers);
      setAttempt(saved.attempt);
      setSource(saved.source);
    }, 0);
    return () => window.clearTimeout(restoreTimer);
  }, []);

  function preserveStudySession() {
    const snapshot: StudySessionSnapshot = {
      version: 1,
      screen: screen === "loading" ? "input" : screen,
      notes,
      sourceType,
      pdfData,
      pdfStudyMode,
      pageRange,
      mode,
      flashcards,
      quiz,
      answers,
      attempt,
      source,
    };
    try {
      window.sessionStorage.setItem(AUTH_STUDY_SESSION_KEY, JSON.stringify(snapshot));
    } catch {
      const compact: StudySessionSnapshot = {
        ...snapshot,
        notes: sourceType === "manual" ? notes.slice(0, 20_000) : "",
        sourceType: "manual",
        pdfData: null,
        pdfStudyMode: "complete",
        pageRange: { start: 1, end: 1 },
      };
      try { window.sessionStorage.setItem(AUTH_STUDY_SESSION_KEY, JSON.stringify(compact)); } catch { /* Auth can continue if storage is unavailable. */ }
    }
  }

  function finishGeneration(nextMode: StudyMode, items: Flashcard[] | QuizQuestion[], generationSource: "ai" | "smart-fallback") {
    setSource(generationSource);
    if (nextMode === "flashcards") {
      setFlashcards(items as Flashcard[]);
      setScreen("flashcards");
    } else {
      setQuiz(items as QuizQuestion[]);
      setScreen("quiz");
    }
    setProcessingProgress(null);
  }

  async function generateLargePdf(nextMode: StudyMode) {
    if (!pdfData) throw new Error("Please upload the PDF again.");
    setProcessingProgress({ stage: "preparing", current: 0, total: 0 });

    const editedSmallPdf = pdfData.totalWordCount <= MANUAL_WORD_LIMIT && countWords(notes) > MANUAL_WORD_LIMIT;
    const pages = editedSmallPdf
      ? [{ pageNumber: 1, text: notes, wordCount: countWords(notes) }]
      : getSelectedPdfPages(pdfData, pdfStudyMode, pageRange);
    const chunks = chunkPdfPages(pages);
    if (!chunks.length) throw new Error("The selected pages do not contain enough readable text.");

    const cacheKey = JSON.stringify({
      nextMode,
      fileName: pdfData.fileName,
      fileSize: pdfData.fileSize,
      pdfStudyMode: editedSmallPdf ? "edited-text" : pdfStudyMode,
      pageRange,
      chunks: chunks.map((chunk) => [chunk.wordCount, chunk.pageNumbers, chunk.text.slice(0, 60), chunk.text.slice(-60)]),
    });
    const cached = generationCache.current?.key === cacheKey ? generationCache.current.results : [];
    let results: GenerationResult[];
    try {
      results = await processPdfChunksSequentially(
        chunks,
        (chunk) => generateStudyMaterial(chunk.text, nextMode),
        {
          completedResults: cached,
          onProgress: (index, total) => setProcessingProgress({ stage: "processing", current: index + 1, total }),
          onResult: (completed) => { generationCache.current = { key: cacheKey, results: completed }; },
        },
      );
    } catch (caught) {
      if (caught instanceof PdfChunkProcessingError) {
        throw new Error(`We couldn't process section ${caught.sectionIndex + 1} of ${caught.totalSections}. Your study set hasn't been completed. ${caught.completedResults.length ? "Completed sections are saved — retry to continue." : "Please retry."}`);
      }
      throw caught;
    }

    setProcessingProgress({ stage: "combining", current: chunks.length, total: chunks.length });
    const generationSource = results.some((result) => result.source === "ai") ? "ai" : "smart-fallback";
    const items = nextMode === "flashcards"
      ? mergeFlashcardGroups(results.map((result) => result.items as Flashcard[][][number]))
      : mergeQuizGroups(results.map((result) => result.items as QuizQuestion[][][number]));
    if (items.length < 4) throw new Error("The selected PDF content did not produce enough unique study questions. Try a wider page range.");
    generationCache.current = null;
    finishGeneration(nextMode, items, generationSource);
  }

  async function generate(nextMode: StudyMode) {
    setMode(nextMode);
    setError("");
    setScreen("loading");
    try {
      const needsChunking = sourceType === "pdf" && Boolean(pdfData) && (pdfData!.totalWordCount > MANUAL_WORD_LIMIT || countWords(notes) > MANUAL_WORD_LIMIT);
      if (needsChunking) {
        await generateLargePdf(nextMode);
        return;
      }
      const result = await generateStudyMaterial(notes, nextMode);
      generationCache.current = null;
      finishGeneration(nextMode, result.items, result.source);
    } catch (caught) {
      setProcessingProgress(null);
      setError(caught instanceof Error ? caught.message : "Something went wrong generating your study material. Try again or shorten your notes.");
      setScreen("input");
    }
  }

  function handlePdfExtracted(pdf: ExtractedPdf) {
    setSourceType("pdf");
    setPdfData(pdf);
    setPdfStudyMode("complete");
    setPageRange({ start: 1, end: pdf.pageCount });
    generationCache.current = null;
  }

  function clearPdfState() {
    setSourceType("manual");
    setPdfData(null);
    setPdfStudyMode("complete");
    setPageRange({ start: 1, end: 1 });
    setProcessingProgress(null);
    generationCache.current = null;
  }

  function resetSession() {
    setScreen("input");
    setNotes("");
    setSourceType("manual");
    setPdfData(null);
    setPdfStudyMode("complete");
    setPageRange({ start: 1, end: 1 });
    setProcessingProgress(null);
    setError("");
    setAnswers([]);
    setFlashcards([]);
    setQuiz([]);
    setAttempt(0);
    generationCache.current = null;
  }

  return (
    <main className="app-shell">
      <nav className="topbar" aria-label="Primary navigation">
        <button className="brand" onClick={resetSession} aria-label="Buddy AI home">
          <span className="brand-mark" aria-hidden="true">B</span><span>Buddy <em>AI</em></span>
        </button>
        <AuthNav user={user} signInPath={signInPath} signOutPath={signOutPath} onAuthNavigate={preserveStudySession} />
      </nav>

      {screen === "input" && (
        <InputScreen
          notes={notes}
          setNotes={setNotes}
          sourceType={sourceType}
          pdfData={pdfData}
          pdfStudyMode={pdfStudyMode}
          setPdfStudyMode={(nextMode) => { setPdfStudyMode(nextMode); generationCache.current = null; }}
          pageRange={pageRange}
          setPageRange={(range) => { setPageRange(range); generationCache.current = null; }}
          onPdfCleared={clearPdfState}
          onPdfExtracted={handlePdfExtracted}
          onGenerate={generate}
          error={error}
          clearError={() => setError("")}
          onError={setError}
        />
      )}
      {screen === "loading" && <LoadingScreen mode={mode} progress={processingProgress} />}
      {screen === "flashcards" && <FlashcardScreen cards={flashcards} onStartOver={resetSession} />}
      {screen === "quiz" && <QuizScreen key={attempt} questions={quiz} onComplete={(nextAnswers) => { setAnswers(nextAnswers); setScreen("results"); }} onStartOver={resetSession} />}
      {screen === "results" && <ResultsScreen questions={quiz} answers={answers} onRetry={() => { setAttempt((value) => value + 1); setScreen("quiz"); }} onNewNotes={resetSession} />}

      {screen !== "input" && screen !== "loading" && (
        <p className="generation-source">{source === "ai" ? "✦ Generated with AI" : "✦ Smart study mode"} · Nothing is saved</p>
      )}
    </main>
  );
}
