"use client";

import { useEffect, useRef, useState } from "react";
import type { ChatGPTUser } from "../chatgpt-auth";
import type { SaveStudySetInput, StudySourceInput } from "../services/studyPersistence";
import type { UsageSummary } from "../services/usageTypes";
import { saveQuizAttemptRequest, saveStudySetRequest } from "../services/studyPersistenceClient";
import type { ExtractedPdf, Flashcard, GenerationResult, GenerationSettings, PageRange, PdfProcessingProgress, PdfStudyMode, QuizQuestion, StudyMode, StudySetSource } from "../types";
import { GenerationRequestError, cancelGenerationRequest, completeGenerationRequest, generateStudyMaterial, loadUsageSummary } from "../utils/aiClient";
import { mergeFlashcardGroups, mergeQuizGroups } from "../utils/deduplicateQuestions";
import { buildPdfPageSpans, chunkPdfPages, getSelectedPdfPages } from "../utils/pdfChunker";
import { createDefaultGenerationSettings, distributeGenerationCount, generationSettingsError, parseStoredGenerationSettings, requestSettingsForMode } from "../utils/generationSettings";
import { PdfChunkProcessingError, processPdfChunksSequentially } from "../utils/processPdfChunks";
import { countWords, MANUAL_WORD_LIMIT, takeFirstWords } from "../utils/studyMaterial";
import { SAMPLE_NOTES, SAMPLE_TITLE } from "../utils/onboardingContent";
import { trackProductEvent } from "../utils/productAnalytics";
import type { ExperimentAssignment } from "../services/experimentTypes";
import { AppHeader } from "./AppHeader";
import { FlashcardScreen } from "./FlashcardScreen";
import { StudyChatWorkspace } from "./StudyChatWorkspace";
import { InputScreen } from "./InputScreen";
import { LoadingScreen } from "./LoadingScreen";
import { QuizScreen } from "./QuizScreen";
import { ResultsScreen } from "./ResultsScreen";
import { SaveStudySetPanel, type SaveState } from "./SaveStudySetPanel";

type Screen = "input" | "loading" | "flashcards" | "quiz" | "results";
type GenerationCache = { key: string; results: GenerationResult[] };
type Props = { user: ChatGPTUser | null; signInPath: string; signOutPath: string; onboardingExperiment: ExperimentAssignment<"onboarding_primary_cta">; entryMode?: "study" | "chat" };
type AttemptPersistence = { state: "idle" | "saving" | "saved" | "error"; message: string };

type StudySessionSnapshot = {
  version: 1;
  screen: Exclude<Screen, "loading">;
  notes: string;
  sourceType: StudySetSource;
  pdfData: ExtractedPdf | null;
  pdfStudyMode: PdfStudyMode;
  pageRange: PageRange;
  mode: StudyMode;
  flashcards: Flashcard[];
  quiz: QuizQuestion[];
  answers: number[];
  attempt: number;
  source: "ai" | "smart-fallback";
  generationSettings: GenerationSettings;
};

const AUTH_STUDY_SESSION_KEY = "buddy-ai:auth-redirect-study-session";
const SCREENS = new Set<StudySessionSnapshot["screen"]>(["input", "flashcards", "quiz", "results"]);

function freshKey() {
  return crypto.randomUUID();
}

function stableTextHash(value: string) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function defaultStudySetTitle(sourceType: StudySetSource, pdf: ExtractedPdf | null, notes: string) {
  if (sourceType === "pdf" && pdf?.fileName) {
    return pdf.fileName.replace(/\.pdf$/i, "").trim().slice(0, 120) || "PDF Study Set";
  }
  const words = notes.trim().replace(/\s+/g, " ").split(" ").slice(0, 8).join(" ");
  if (words) return `${words}${notes.trim().replace(/\s+/g, " ").split(" ").length > 8 ? "…" : ""}`.slice(0, 120);
  return `Study Set — ${new Intl.DateTimeFormat("en", { month: "short", day: "numeric" }).format(new Date())}`;
}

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
    const pdfData = value.pdfData ? {
      ...value.pdfData,
      extractionMethod: value.pdfData.extractionMethod || "digital",
      ocrPageCount: value.pdfData.ocrPageCount || 0,
      pages: value.pdfData.pages.map((page) => ({ ...page, extractionMethod: page.extractionMethod || "digital" })),
    } : null;
    return { ...value, pdfData, generationSettings: parseStoredGenerationSettings(value.generationSettings) || createDefaultGenerationSettings() } as StudySessionSnapshot;
  } catch {
    return null;
  }
}

export function BuddyApp({ user, signInPath, signOutPath, onboardingExperiment, entryMode = "study" }: Props) {
  const [screen, setScreen] = useState<Screen>("input");
  const [inputKey, setInputKey] = useState(0);
  const [notes, setNotes] = useState("");
  const [sourceType, setSourceType] = useState<StudySetSource>("manual");
  const [pdfData, setPdfData] = useState<ExtractedPdf | null>(null);
  const [pdfStudyMode, setPdfStudyMode] = useState<PdfStudyMode>("complete");
  const [pageRange, setPageRange] = useState<PageRange>({ start: 1, end: 1 });
  const [processingProgress, setProcessingProgress] = useState<PdfProcessingProgress | null>(null);
  const [mode, setMode] = useState<StudyMode>("flashcards");
  const [generationSettings, setGenerationSettings] = useState<GenerationSettings>(createDefaultGenerationSettings);
  const [flashcards, setFlashcards] = useState<Flashcard[]>([]);
  const [quiz, setQuiz] = useState<QuizQuestion[]>([]);
  const [answers, setAnswers] = useState<number[]>([]);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [source, setSource] = useState<"ai" | "smart-fallback">("smart-fallback");
  const [studySetTitle, setStudySetTitle] = useState("");
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [saveMessage, setSaveMessage] = useState("");
  const [savedStudySetId, setSavedStudySetId] = useState<string | null>(null);
  const [attemptPersistence, setAttemptPersistence] = useState<AttemptPersistence>({ state: "idle", message: "" });
  const [usageSummary, setUsageSummary] = useState<UsageSummary | null>(null);
  const [usageLoading, setUsageLoading] = useState(true);
  const generationCache = useRef<GenerationCache | null>(null);
  const generationIntent = useRef<{ fingerprint: string; id: string } | null>(null);
  const generationBusy = useRef(false);
  const saveKey = useRef("");
  const attemptKey = useRef("");
  const savedStudySetIdRef = useRef<string | null>(null);
  const savePromise = useRef<Promise<string> | null>(null);
  const quizSubmissionStarted = useRef(false);
  const sampleActive = useRef(false);
  const flashcardSessionCompleted = useRef(false);

  useEffect(() => {
    trackProductEvent("onboarding_started");
    if (!user) trackProductEvent("guest_started");
    const url = new URL(window.location.href);
    if (url.searchParams.get("new") === "1") {
      window.sessionStorage.removeItem(AUTH_STUDY_SESSION_KEY);
      url.searchParams.delete("new");
      window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
      return;
    }
    if (url.searchParams.get("sample") === "1") {
      url.searchParams.delete("sample");
      window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
      const sampleTimer = window.setTimeout(() => {
        sampleActive.current = true;
        setNotes(SAMPLE_NOTES);
        setStudySetTitle(SAMPLE_TITLE);
        setSourceType("manual");
        trackProductEvent("source_selected", { sourceType: "sample" });
        trackProductEvent("first_source_added", { sourceType: "sample" });
      }, 0);
      return () => window.clearTimeout(sampleTimer);
    }
    const requestedSource = url.searchParams.get("start");
    if (requestedSource === "pdf" || requestedSource === "notes") {
      url.searchParams.delete("start");
      window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
      const sourceTimer = window.setTimeout(() => setSourceType(requestedSource === "pdf" ? "pdf" : "manual"), 0);
      return () => window.clearTimeout(sourceTimer);
    }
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
      setGenerationSettings(saved.generationSettings);
      setFlashcards(saved.flashcards);
      setQuiz(saved.quiz);
      setAnswers(saved.answers);
      setAttempt(saved.attempt);
      setSource(saved.source);
      setStudySetTitle(defaultStudySetTitle(saved.sourceType, saved.pdfData, saved.notes));
      saveKey.current = freshKey();
      attemptKey.current = freshKey();
      if (user) {
        const restoredSource = saved.sourceType === "pdf" ? (saved.pdfData?.extractionMethod === "ocr" ? "ocr" : "pdf") : "manual";
        trackProductEvent("signup_completed_after_value", { sourceType: restoredSource, studyMode: saved.mode });
        trackProductEvent("first_source_added", { sourceType: restoredSource });
        trackProductEvent("first_generation_completed", { sourceType: restoredSource, studyMode: saved.mode });
        trackProductEvent("first_study_session_started", { sourceType: restoredSource, studyMode: saved.mode });
        trackProductEvent("first_value_reached", { sourceType: restoredSource, studyMode: saved.mode });
      }
    }, 0);
    return () => window.clearTimeout(restoreTimer);
  }, [user]);

  useEffect(() => {
    if (sourceType === "manual" && countWords(notes) >= 5) {
      trackProductEvent("first_source_added", { sourceType: sampleActive.current ? "sample" : "manual" });
    }
  }, [notes, sourceType]);

  useEffect(() => {
    let active = true;
    void loadUsageSummary()
      .then((usage) => { if (active) setUsageSummary(usage); })
      .catch(() => undefined)
      .finally(() => { if (active) setUsageLoading(false); });
    return () => { active = false; };
  }, [user?.userId]);

  function requestIdForGeneration(nextMode: StudyMode) {
    const fingerprint = JSON.stringify({
      nextMode,
      sourceType,
      notesHash: stableTextHash(notes),
      notesLength: notes.length,
      fileName: pdfData?.fileName || null,
      fileSize: pdfData?.fileSize || null,
      extractionMethod: pdfData?.extractionMethod || null,
      pdfStudyMode,
      pageRange,
      settings: requestSettingsForMode(generationSettings, nextMode),
    });
    if (generationIntent.current?.fingerprint === fingerprint) return generationIntent.current.id;
    const next = { fingerprint, id: freshKey() };
    generationIntent.current = next;
    return next.id;
  }

  function usageSource() {
    if (sourceType === "manual") return "manual" as const;
    return pdfData?.extractionMethod === "digital" ? "pdf" as const : "ocr" as const;
  }

  function preserveStudySession(openChat = false) {
    const snapshot: StudySessionSnapshot = {
      version: 1,
      screen: openChat || screen === "loading" ? "input" : screen,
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
      generationSettings,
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
    const title = defaultStudySetTitle(sourceType, pdfData, notes);
    setSource(generationSource);
    setStudySetTitle(title);
    setSaveState("idle");
    setSaveMessage("");
    setSavedStudySetId(null);
    savedStudySetIdRef.current = null;
    savePromise.current = null;
    saveKey.current = freshKey();
    attemptKey.current = freshKey();
    quizSubmissionStarted.current = false;
    flashcardSessionCompleted.current = false;
    setAttemptPersistence({ state: "idle", message: "" });
    if (nextMode === "flashcards") {
      setFlashcards(items as Flashcard[]);
      setScreen("flashcards");
    } else {
      setQuiz(items as QuizQuestion[]);
      setScreen("quiz");
    }
    setProcessingProgress(null);
    const eventSource = sampleActive.current ? "sample" : usageSource();
    trackProductEvent("first_generation_completed", { sourceType: eventSource, studyMode: nextMode });
    trackProductEvent("first_study_session_started", { sourceType: eventSource, studyMode: nextMode });
    trackProductEvent("first_value_reached", { sourceType: eventSource, studyMode: nextMode });
  }

  async function generateLargePdf(nextMode: StudyMode, generationRequestId: string) {
    if (!pdfData) throw new Error("Please upload the PDF again.");
    setProcessingProgress({ stage: "preparing", current: 0, total: 0 });

    const editedSmallPdf = pdfData.totalWordCount <= MANUAL_WORD_LIMIT && countWords(notes) > MANUAL_WORD_LIMIT;
    const pages = editedSmallPdf
      ? [{ pageNumber: 1, text: notes, wordCount: countWords(notes), extractionMethod: pdfData.extractionMethod === "ocr" ? "ocr" as const : "digital" as const }]
      : getSelectedPdfPages(pdfData, pdfStudyMode, pageRange);
    const chunks = chunkPdfPages(pages);
    if (!chunks.length) throw new Error("The selected pages do not contain enough readable text.");
    const requestedSettings = requestSettingsForMode(generationSettings, nextMode);
    const distributedCounts = distributeGenerationCount(requestedSettings.count, chunks.length);
    const studyChunks = chunks
      .map((chunk, index) => ({ chunk, count: distributedCounts[index] }))
      .filter((entry) => entry.count > 0);
    if (!studyChunks.length) throw new Error("The selected pages do not contain enough study material.");

    const cacheKey = JSON.stringify({
      nextMode,
      fileName: pdfData.fileName,
      fileSize: pdfData.fileSize,
      pdfStudyMode: editedSmallPdf ? "edited-text" : pdfStudyMode,
      pageRange,
      settings: requestedSettings,
      distributedCounts,
      chunks: studyChunks.map(({ chunk, count }) => [count, chunk.wordCount, chunk.pageNumbers, chunk.text.slice(0, 60), chunk.text.slice(-60)]),
    });
    const cached = generationCache.current?.key === cacheKey ? generationCache.current.results : [];
    let results: GenerationResult[];
    try {
      results = await processPdfChunksSequentially(
        studyChunks,
        ({ chunk, count }, sectionIndex) => {
          return generateStudyMaterial(chunk.text, nextMode, { ...requestedSettings, count }, {
            generationRequestId,
            sourceType: usageSource(),
            chunkCount: studyChunks.length,
            chunkIndex: sectionIndex,
            pageCount: pdfData.pageCount,
          }, { index: sectionIndex, total: studyChunks.length });
        },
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

    setProcessingProgress({ stage: "combining", current: studyChunks.length, total: studyChunks.length });
    const generationSource = results.some((result) => result.source === "ai") ? "ai" : "smart-fallback";
    const items = nextMode === "flashcards"
      ? mergeFlashcardGroups(results.map((result) => result.items as Flashcard[][][number]), requestedSettings.count)
      : mergeQuizGroups(results.map((result) => result.items as QuizQuestion[][][number]), requestedSettings.count);
    if (items.length < requestedSettings.count) {
      await cancelGenerationRequest(generationRequestId);
      throw new Error(`The selected PDF produced only ${items.length} unique, source-supported items out of ${requestedSettings.count}. Try a wider page range or request fewer items.`);
    }
    setUsageSummary(await completeGenerationRequest(generationRequestId));
    generationCache.current = null;
    generationIntent.current = null;
    finishGeneration(nextMode, items, generationSource);
  }

  async function generate(nextMode: StudyMode, chatNotes?: string) {
    const generationNotes = chatNotes ?? notes;
    if (chatNotes) setNotes(chatNotes);
    if (generationBusy.current) return;
    const settingsError = generationSettingsError(generationSettings);
    if (settingsError) {
      setError(settingsError);
      return;
    }
    setMode(nextMode);
    setError("");
    setScreen("loading");
    generationBusy.current = true;
    const generationRequestId = requestIdForGeneration(nextMode);
    trackProductEvent("first_generation_started", { sourceType: sampleActive.current ? "sample" : usageSource(), studyMode: nextMode });
    try {
      const needsChunking = sourceType === "pdf" && Boolean(pdfData) && (pdfData!.totalWordCount > MANUAL_WORD_LIMIT || countWords(notes) > MANUAL_WORD_LIMIT);
      if (needsChunking) {
        await generateLargePdf(nextMode, generationRequestId);
        return;
      }
      const result = await generateStudyMaterial(generationNotes, nextMode, requestSettingsForMode(generationSettings, nextMode), {
        generationRequestId,
        sourceType: usageSource(),
        chunkCount: 1,
        chunkIndex: 0,
        pageCount: sourceType === "pdf" ? pdfData?.pageCount ?? null : null,
      });
      setUsageSummary(await completeGenerationRequest(generationRequestId));
      generationCache.current = null;
      generationIntent.current = null;
      finishGeneration(nextMode, result.items, result.source);
    } catch (caught) {
      if (caught instanceof GenerationRequestError && caught.usage) setUsageSummary(caught.usage);
      if (caught instanceof GenerationRequestError && caught.code === "generation_step_mismatch") {
        generationIntent.current = null;
        generationCache.current = null;
      }
      setProcessingProgress(null);
      const fallback = caught instanceof Error ? caught.message : "Something went wrong generating your study material. Try again or shorten your notes.";
      setError(caught instanceof GenerationRequestError && caught.code === "usage_limit_reached" ? `You've reached today's AI limit. Your notes are still here. ${fallback}` : fallback);
      setScreen("input");
    } finally {
      generationBusy.current = false;
    }
  }

  function handlePdfExtracted(pdf: ExtractedPdf, preserveSelection = false) {
    sampleActive.current = false;
    setSourceType("pdf");
    setPdfData(pdf);
    if (!preserveSelection) {
      setPdfStudyMode("complete");
      setPageRange({ start: 1, end: pdf.pageCount });
    }
    if (pdf.totalWordCount <= MANUAL_WORD_LIMIT) {
      setGenerationSettings((current) => ({ ...current, flashcardCount: Math.min(current.flashcardCount, 20), quizQuestionCount: Math.min(current.quizQuestionCount, 20) }));
    }
    generationCache.current = null;
    generationIntent.current = null;
    trackProductEvent("first_source_added", { sourceType: pdf.extractionMethod === "ocr" ? "ocr" : "pdf" });
  }

  function clearPdfState() {
    setSourceType("manual");
    setPdfData(null);
    setPdfStudyMode("complete");
    setPageRange({ start: 1, end: 1 });
    setProcessingProgress(null);
    setGenerationSettings((current) => ({ ...current, flashcardCount: Math.min(current.flashcardCount, 20), quizQuestionCount: Math.min(current.quizQuestionCount, 20) }));
    generationCache.current = null;
    generationIntent.current = null;
  }

  function resetSession() {
    sampleActive.current = false;
    setInputKey((value) => value + 1);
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
    setStudySetTitle("");
    setSaveState("idle");
    setSaveMessage("");
    setSavedStudySetId(null);
    savedStudySetIdRef.current = null;
    savePromise.current = null;
    saveKey.current = "";
    attemptKey.current = "";
    quizSubmissionStarted.current = false;
    setAttemptPersistence({ state: "idle", message: "" });
    generationCache.current = null;
    generationIntent.current = null;
  }

  function studySourceInput(): StudySourceInput {
    if (sourceType === "manual" || !pdfData) {
      const wordCount = countWords(notes);
      return {
        title: studySetTitle.trim(),
        sourceType: "manual",
        sourceText: notes,
        sourceFileName: null,
        sourcePageCount: null,
        sourceWordCount: wordCount,
        extractionMethod: null,
        pdfStudyMode: null,
        selectedPageStart: null,
        selectedPageEnd: null,
        studiedWordCount: wordCount,
      };
    }

    const editedSmallPdf = pdfData.totalWordCount <= MANUAL_WORD_LIMIT && countWords(notes) > MANUAL_WORD_LIMIT;
    const pageBasedGeneration = pdfData.totalWordCount > MANUAL_WORD_LIMIT && !editedSmallPdf;
    const selectedPages = pageBasedGeneration
      ? pdfStudyMode === "first-2000"
        ? (() => {
          let remainingWords = 2000;
          return pdfData.pages.flatMap((page) => {
            const text = takeFirstWords(page.text, remainingWords);
            remainingWords -= countWords(text);
            return text ? [{ ...page, text }] : [];
          });
        })()
        : getSelectedPdfPages(pdfData, pdfStudyMode, pageRange)
      : [];
    const studiedText = pageBasedGeneration
      ? selectedPages.map((page) => page.text).join("\n\n")
      : notes;
    const sourcePagesForCitation = pageBasedGeneration
      ? selectedPages
      : notes === pdfData.combinedText ? pdfData.pages.filter((page) => page.text) : [];
    const sourcePageSpans = sourcePagesForCitation.length ? buildPdfPageSpans(sourcePagesForCitation) : null;
    return {
      title: studySetTitle.trim(),
      sourceType: "pdf",
      sourceText: studiedText,
      sourcePageSpans,
      sourceFileName: pdfData.fileName,
      sourcePageCount: pdfData.pageCount,
      sourceWordCount: pdfData.totalWordCount,
      extractionMethod: pdfData.extractionMethod,
      pdfStudyMode,
      selectedPageStart: pdfStudyMode === "selected" ? pageRange.start : null,
      selectedPageEnd: pdfStudyMode === "selected" ? pageRange.end : null,
      studiedWordCount: countWords(studiedText),
    };
  }

  function savePayload(contentType: StudyMode): SaveStudySetInput {
    if (!saveKey.current) saveKey.current = freshKey();
    return {
      ...studySourceInput(),
      clientSaveKey: saveKey.current,
      studySetId: savedStudySetIdRef.current,
      contentType,
      flashcards: contentType === "flashcards" ? flashcards : [],
      quiz: contentType === "quiz" ? quiz : [],
      generationSettings,
    };
  }

  function ensureStudySetSaved(contentType: StudyMode): Promise<string> {
    if (savedStudySetIdRef.current) return Promise.resolve(savedStudySetIdRef.current);
    if (savePromise.current) return savePromise.current;

    setSaveState("saving");
    setSaveMessage("Saving your study material securely…");
    const request = saveStudySetRequest(savePayload(contentType))
      .then((saved) => {
        savedStudySetIdRef.current = saved.studySetId;
        setSavedStudySetId(saved.studySetId);
        setSaveState("saved");
        setSaveMessage("Study set saved.");
        return saved.studySetId;
      })
      .catch((caught) => {
        setSaveState("error");
        setSaveMessage(caught instanceof Error ? caught.message : "We couldn't save this study set. Try again.");
        throw caught;
      })
      .finally(() => { savePromise.current = null; });
    savePromise.current = request;
    return request;
  }

  function handleQuizComplete(nextAnswers: number[]) {
    if (quizSubmissionStarted.current) return;
    quizSubmissionStarted.current = true;
    setAnswers(nextAnswers);
    setScreen("results");
    trackProductEvent("first_study_session_completed", { sourceType: sampleActive.current ? "sample" : usageSource(), studyMode: "quiz" });
    if (!user) return;

    if (!attemptKey.current) attemptKey.current = freshKey();
    setAttemptPersistence({ state: "saving", message: "Saving your quiz attempt…" });
    void ensureStudySetSaved("quiz")
      .then((studySetId) => saveQuizAttemptRequest({ studySetId, clientAttemptKey: attemptKey.current, answers: nextAnswers }))
      .then(() => setAttemptPersistence({ state: "saved", message: "Quiz attempt saved." }))
      .catch(() => setAttemptPersistence({ state: "error", message: "Your score is available, but we couldn't save this attempt." }));
  }

  function startAdaptivePractice() {
    if (!quiz.length) return;
    if (!user) {
      window.sessionStorage.setItem("buddy-ai:adaptive-guest", JSON.stringify({ title: studySetTitle || defaultStudySetTitle(sourceType, pdfData, notes), quiz, difficulty: generationSettings.difficulty }));
      window.location.assign("/adaptive?scope=study_set");
      return;
    }
    void ensureStudySetSaved("quiz")
      .then((studySetId) => window.location.assign(`/adaptive?scope=study_set&studySet=${encodeURIComponent(studySetId)}`))
      .catch(() => undefined);
  }

  const currentSavePanel = (contentType: StudyMode) => (
    <SaveStudySetPanel
      isAuthenticated={Boolean(user)}
      signInPath={signInPath}
      title={studySetTitle}
      onTitleChange={(title) => { setStudySetTitle(title); if (saveState === "error") { setSaveState("idle"); setSaveMessage(""); } }}
      onSave={() => { void ensureStudySetSaved(contentType).catch(() => undefined); }}
      onAuthNavigate={() => preserveStudySession()}
      onPromptShown={() => trackProductEvent("signup_prompt_shown", { sourceType: sampleActive.current ? "sample" : usageSource(), studyMode: contentType })}
      state={saveState}
      message={saveMessage}
    />
  );

  return (
    <main className={`app-shell ${entryMode === 'chat' && screen === 'input' ? 'buddy-chat-shell' : ''}`}>
      <AppHeader
        user={user}
        signInPath={signInPath}
        signOutPath={signOutPath}
        active={entryMode === "chat" ? "buddy" : "home"}
        onBuddyNavigate={() => preserveStudySession(true)}
        onNewStudy={entryMode === "study" ? resetSession : undefined}
        onNavigate={() => preserveStudySession()}
      />

      <div hidden={screen !== "input"}>
        {entryMode === "chat" ? <StudyChatWorkspace key={inputKey} notes={notes} pdf={pdfData} pdfStudyMode={pdfStudyMode} pageRange={pageRange} userId={user?.userId} onRestore={(text, pdf) => { clearPdfState(); setNotes(text); if (pdf) handlePdfExtracted(pdf); }} onNewChat={() => { clearPdfState(); setNotes(""); }} onStudy={(mode, text) => void generate(mode, text)}>
        <InputScreen
          key={inputKey}
          notes={notes}
          setNotes={(value) => { if (value !== SAMPLE_NOTES) sampleActive.current = false; setNotes(value); }}
          sourceType={sourceType}
          pdfData={pdfData}
          pdfStudyMode={pdfStudyMode}
          setPdfStudyMode={(nextMode) => { setPdfStudyMode(nextMode); generationCache.current = null; }}
          pageRange={pageRange}
          setPageRange={(range) => { setPageRange(range); generationCache.current = null; }}
          onPdfCleared={clearPdfState}
          onPdfExtracted={handlePdfExtracted}
          onGenerate={generate}
          generationSettings={generationSettings}
          setGenerationSettings={(next) => { setGenerationSettings(next); generationCache.current = null; }}
          error={error}
          clearError={() => setError("")}
          onError={setError}
          usageSummary={usageSummary}
          usageLoading={usageLoading}
          onUseSample={() => { sampleActive.current = true; setNotes(SAMPLE_NOTES); setStudySetTitle(SAMPLE_TITLE); setSourceType("manual"); setError(""); trackProductEvent("first_source_added", { sourceType: "sample" }); }}
          onSourceSelected={(selected) => trackProductEvent("source_selected", { sourceType: selected })}
          onboardingExperiment={onboardingExperiment}
        />
        </StudyChatWorkspace> : <InputScreen
          key={inputKey}
          notes={notes}
          setNotes={(value) => { if (value !== SAMPLE_NOTES) sampleActive.current = false; setNotes(value); }}
          sourceType={sourceType}
          pdfData={pdfData}
          pdfStudyMode={pdfStudyMode}
          setPdfStudyMode={(nextMode) => { setPdfStudyMode(nextMode); generationCache.current = null; }}
          pageRange={pageRange}
          setPageRange={(range) => { setPageRange(range); generationCache.current = null; }}
          onPdfCleared={clearPdfState}
          onPdfExtracted={handlePdfExtracted}
          onGenerate={generate}
          generationSettings={generationSettings}
          setGenerationSettings={(next) => { setGenerationSettings(next); generationCache.current = null; }}
          error={error}
          clearError={() => setError("")}
          onError={setError}
          usageSummary={usageSummary}
          usageLoading={usageLoading}
          onUseSample={() => { sampleActive.current = true; setNotes(SAMPLE_NOTES); setStudySetTitle(SAMPLE_TITLE); setSourceType("manual"); setError(""); trackProductEvent("first_source_added", { sourceType: "sample" }); }}
          onSourceSelected={(selected) => trackProductEvent("source_selected", { sourceType: selected })}
          onboardingExperiment={onboardingExperiment}
        />}
      </div>
      {screen !== "input" && screen !== "loading" && <button className="secondary-button" onClick={() => setScreen("input")}>← Back to {entryMode === "chat" ? "chat" : "study material"}</button>}
      {screen === "loading" && <LoadingScreen mode={mode} progress={processingProgress} />}
      {screen === "flashcards" && <><FlashcardScreen cards={flashcards} onStartOver={resetSession} savePanel={currentSavePanel("flashcards")} onComplete={() => { if (flashcardSessionCompleted.current) return; flashcardSessionCompleted.current = true; trackProductEvent("first_study_session_completed", { sourceType: sampleActive.current ? "sample" : usageSource(), studyMode: "flashcards" }); }} /><div className="first-result-next"><span aria-hidden="true">✓</span><div><b>Your flashcards are ready</b><p>Start with card 1, then build a quiz when you feel ready.</p></div><button className="secondary-button" type="button" onClick={() => void generate("quiz")}>Generate Quiz</button></div></>}
      {screen === "quiz" && <QuizScreen key={attempt} questions={quiz} onComplete={handleQuizComplete} onStartOver={resetSession} savePanel={currentSavePanel("quiz")} />}
      {screen === "results" && <ResultsScreen questions={quiz} answers={answers} onRetry={() => { setAttempt((value) => value + 1); attemptKey.current = freshKey(); quizSubmissionStarted.current = false; setAttemptPersistence({ state: "idle", message: "" }); setScreen("quiz"); }} onNewNotes={resetSession} persistenceMessage={attemptPersistence.message} persistenceWarning={attemptPersistence.state === "error"} showNextAction={Boolean(user) && attemptPersistence.state === "saved"} />}
      {savedStudySetId && screen !== "input" && screen !== "loading" && <div className="saved-tutor-shortcut"><div><b>Ask anything about these notes or this PDF</b><p>Continue with Buddy in a source-aware chat. Ask follow-ups or request a specific answer length.</p></div><a className="secondary-button link-button" href={`/study/${encodeURIComponent(savedStudySetId)}`}>Ask Buddy →</a></div>}
      {screen === "results" && <div className="learning-insights-intro"><span aria-hidden="true">✦</span><div><b>Learning Insights starts here</b><p>Saved quiz results help Buddy identify stronger and weaker topics over time.</p></div>{user && <a className="secondary-button link-button" href="/progress">View Insights</a>}</div>}
      {(screen === "quiz" || screen === "results") && quiz.length > 0 && <div className="adaptive-inline-cta"><span aria-hidden="true">✦</span><div><b>Want questions that adjust as you answer?</b><p>Adaptive Practice changes difficulty after clear answer streaks.</p></div><button type="button" className="secondary-button" onClick={startAdaptivePractice}>Start Adaptive Practice</button></div>}

      {screen !== "input" && screen !== "loading" && (
        <p className="generation-source">{source === "ai" ? "✦ Generated with AI" : "Basic text-based draft · Check every answer against your source"} · {user ? (savedStudySetId ? "Saved securely" : "Not saved yet") : "Session only"}</p>
      )}
    </main>
  );
}
