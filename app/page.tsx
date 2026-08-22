"use client";

import { useRef, useState } from "react";
import { FlashcardScreen } from "./components/FlashcardScreen";
import { InputScreen } from "./components/InputScreen";
import { LoadingScreen } from "./components/LoadingScreen";
import { QuizScreen } from "./components/QuizScreen";
import { ResultsScreen } from "./components/ResultsScreen";
import type { ExtractedPdf, Flashcard, GenerationResult, MaterialSource, PageRange, PdfProcessingProgress, PdfStudyMode, QuizQuestion, StudyMode } from "./types";
import { generateStudyMaterial } from "./utils/aiClient";
import { mergeFlashcardGroups, mergeQuizGroups } from "./utils/deduplicateQuestions";
import { chunkPdfPages, getSelectedPdfPages } from "./utils/pdfChunker";
import { PdfChunkProcessingError, processPdfChunksSequentially } from "./utils/processPdfChunks";
import { countWords, MANUAL_WORD_LIMIT } from "./utils/studyMaterial";

type Screen = "input" | "loading" | "flashcards" | "quiz" | "results";
type GenerationCache = { key: string; results: GenerationResult[] };

export default function Home() {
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
        <span className="session-pill"><i /> Private session</span>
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
