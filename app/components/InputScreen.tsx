"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { UsageSummary } from "../services/usageTypes";
import type { ExtractedPdf, GenerationSettings, OcrProgress, PageRange, PdfStudyMode, StudyMode, StudySetSource } from "../types";
import { generationSettingsError } from "../utils/generationSettings";
import { extractTextFromPdf } from "../utils/pdfExtractor";
import { OcrCancelledError, countPagesNeedingOcr, ocrPdfPages } from "../utils/pdfOcr";
import { assessPdfText } from "../utils/pdfTextQuality";
import { countWords, MANUAL_WORD_LIMIT } from "../utils/studyMaterial";
import { GenerationControls } from "./GenerationControls";
import type { OnboardingSourceType } from "../services/onboardingPersistence";
import { PLAN_LIMITS } from "../utils/planConfig";
import { trackExperimentExposure, trackProductEvent } from "../utils/productAnalytics";
import type { ExperimentAssignment } from "../services/experimentTypes";

type Props = {
  notes: string;
  setNotes: (notes: string) => void;
  sourceType: StudySetSource;
  pdfData: ExtractedPdf | null;
  pdfStudyMode: PdfStudyMode;
  setPdfStudyMode: (mode: PdfStudyMode) => void;
  pageRange: PageRange;
  setPageRange: (range: PageRange) => void;
  onPdfCleared: () => void;
  onPdfExtracted: (pdf: ExtractedPdf, preserveSelection?: boolean) => void;
  onGenerate: (mode: StudyMode) => void;
  generationSettings: GenerationSettings;
  setGenerationSettings: (settings: GenerationSettings) => void;
  error: string;
  clearError: () => void;
  onError: (message: string) => void;
  usageSummary: UsageSummary | null;
  usageLoading: boolean;
  onUseSample: () => void;
  onSourceSelected: (source: OnboardingSourceType) => void;
  onboardingExperiment: ExperimentAssignment<"onboarding_primary_cta">;
};

function fileSizeBucket(bytes: number) { return bytes < 1_048_576 ? "under_1mb" as const : bytes < 5_242_880 ? "1_5mb" as const : bytes < 15_728_640 ? "5_15mb" as const : "15mb_plus" as const; }
function pageCountBucket(pages: number) { return pages <= 1 ? "1" as const : pages <= 10 ? "2_10" as const : pages <= 30 ? "11_30" as const : pages <= 100 ? "31_100" as const : "101_plus" as const; }

export function InputScreen({
  notes,
  setNotes,
  sourceType,
  pdfData,
  pdfStudyMode,
  setPdfStudyMode,
  pageRange,
  setPageRange,
  onPdfCleared,
  onPdfExtracted,
  onGenerate,
  generationSettings,
  setGenerationSettings,
  error,
  clearError,
  onError,
  usageSummary,
  usageLoading,
  onUseSample,
  onSourceSelected,
  onboardingExperiment,
}: Props) {
  const fileInput = useRef<HTMLInputElement>(null);
  const notesInput = useRef<HTMLTextAreaElement>(null);
  const [pdfState, setPdfState] = useState<"idle" | "reading" | "ocr">("idle");
  const [pendingOcr, setPendingOcr] = useState<{ file: File; candidate: ExtractedPdf; scannedOnly: boolean } | null>(null);
  const [ocrProgress, setOcrProgress] = useState<OcrProgress | null>(null);
  const [ocrMessage, setOcrMessage] = useState("");
  const [ocrWarning, setOcrWarning] = useState("");
  const ocrController = useRef<AbortController | null>(null);
  const wordCount = countWords(notes);
  const isLargePdf = sourceType === "pdf" && Boolean(pdfData && pdfData.totalWordCount > MANUAL_WORD_LIMIT);
  const rangeInvalid = Boolean(pdfData && pdfStudyMode === "selected" && (
    !Number.isInteger(pageRange.start) || !Number.isInteger(pageRange.end) || pageRange.start < 1 || pageRange.end < pageRange.start || pageRange.end > pdfData.pageCount
  ));
  const materialReady = isLargePdf ? Boolean(pdfData && pdfData.totalWordCount >= 5) : wordCount >= 5;
  const settingsInvalid = Boolean(generationSettingsError(generationSettings));
  const pdfLimits = PLAN_LIMITS[usageSummary?.plan ?? "guest"];
  const invalid = !materialReady || pdfState !== "idle" || Boolean(pendingOcr) || rangeInvalid || settingsInvalid || (sourceType === "manual" && wordCount > MANUAL_WORD_LIMIT) || Boolean(usageSummary?.limitReached);
  const ocrTargetCount = pendingOcr && !rangeInvalid ? countPagesNeedingOcr(pendingOcr.candidate, pdfStudyMode, pageRange, pdfLimits.maxOcrPagesPerPdf) : 0;
  const ocrOverLimit = Boolean(pendingOcr && pdfStudyMode !== "first-2000" && ocrTargetCount > pdfLimits.maxOcrPagesPerPdf);

  useEffect(() => () => {
    ocrController.current?.abort();
  }, []);

  useEffect(() => {
    if (!usageSummary) return;
    if (usageSummary.limitReached) trackProductEvent("limit_reached", { plan: usageSummary.plan, eventContext: "generation_limit" });
    else if (usageSummary.nearLimit) trackProductEvent("limit_warning_shown", { plan: usageSummary.plan, eventContext: "generation_limit" });
  }, [usageSummary]);

  useEffect(() => {
    if (materialReady) return;
    trackExperimentExposure({ experimentId: onboardingExperiment.experimentId, variant: onboardingExperiment.variant, surface: onboardingExperiment.surface, shouldExpose: onboardingExperiment.shouldExpose });
  }, [materialReady, onboardingExperiment.experimentId, onboardingExperiment.shouldExpose, onboardingExperiment.surface, onboardingExperiment.variant]);

  useEffect(() => {
    const url = new URL(window.location.href);
    const start = url.searchParams.get("start");
    if (start !== "pdf" && start !== "notes") return;
    const timer = window.setTimeout(() => {
      if (start === "pdf") fileInput.current?.focus();
      else notesInput.current?.focus();
      document.getElementById("workspace-heading")?.scrollIntoView({ behavior: "smooth", block: "start" });
      onSourceSelected(start === "pdf" ? "pdf" : "manual");
    }, 100);
    url.searchParams.delete("start");
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
    return () => window.clearTimeout(timer);
  }, [onSourceSelected]);

  async function readPdf(file?: File) {
    if (!file) return;
    clearError();
    if (file.type && file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
      onError("Please choose a PDF file.");
      return;
    }
    setNotes("");
    onPdfCleared();
    setPendingOcr(null);
    setOcrProgress(null);
    setOcrMessage("");
    setOcrWarning("");
    setPdfState("reading");
    trackProductEvent("pdf_upload_started", { sourceType: "pdf", fileSizeBucket: fileSizeBucket(file.size) });
    try {
      const extracted = await extractTextFromPdf(file, { maxBytes: pdfLimits.maxPdfBytes, maxPages: pdfLimits.maxPdfPages });
      const safePdf = { sourceType: "pdf" as const, fileSizeBucket: fileSizeBucket(file.size), pageCountBucket: pageCountBucket(extracted.pageCount), success: true };
      trackProductEvent("pdf_upload_completed", safePdf);
      trackProductEvent("pdf_extraction_completed", safePdf);
      setNotes(extracted.combinedText);
      onPdfExtracted(extracted);
      const assessment = assessPdfText(extracted);
      if (!assessment.usable || assessment.pagesNeedingOcr.length > 0) {
        setPendingOcr({ file, candidate: extracted, scannedOnly: assessment.meaningfulPageCount === 0 });
      }
    } catch (caught) {
      const message = caught instanceof Error && /^(This PDF|This looks)/.test(caught.message)
        ? caught.message
        : "Couldn't read this PDF, try pasting text instead.";
      onError(message);
      trackProductEvent("app_error", { pageName: "landing", errorCategory: "pdf_error" });
    } finally {
      setPdfState("idle");
    }
  }

  async function scanPdf() {
    if (!pendingOcr || rangeInvalid || ocrOverLimit) return;
    clearError();
    setOcrMessage("");
    setOcrProgress({ stage: "preparing", current: 0, total: ocrTargetCount, pageNumber: null });
    setPdfState("ocr");
    trackProductEvent("ocr_started", { sourceType: "ocr_pdf", pageCountBucket: pageCountBucket(ocrTargetCount) });
    const controller = new AbortController();
    ocrController.current = controller;
    try {
      const extracted = await ocrPdfPages(pendingOcr.file, pendingOcr.candidate, pdfStudyMode, pageRange, controller.signal, setOcrProgress, { maxBytes: pdfLimits.maxPdfBytes, maxPages: pdfLimits.maxPdfPages, maxOcrPages: pdfLimits.maxOcrPagesPerPdf });
      if (extracted.totalWordCount < 5) throw new Error("We couldn't read enough text from this PDF. Try a clearer scan, choose different pages, or paste the text manually.");
      setNotes(extracted.combinedText);
      onPdfExtracted(extracted, true);
      setPendingOcr(null);
      const quality = extracted.ocrAverageConfidence;
      setOcrWarning(quality !== undefined && quality < 70
        ? "Some scanned text was difficult to read. Review and edit it before generating."
        : "Scanned text may not be perfect. Review and edit it before generating.");
      setOcrMessage(pdfStudyMode === "first-2000" && extracted.totalWordCount >= 2000 ? "Using the first 2,000 extracted words." : "Scan complete. Your extracted text is ready to review.");
      trackProductEvent("ocr_completed", { sourceType: "ocr_pdf", pageCountBucket: pageCountBucket(ocrTargetCount), success: true });
    } catch (caught) {
      if (caught instanceof OcrCancelledError) {
        setOcrMessage("Scanning cancelled. Your PDF is still ready if you want to try again.");
      } else {
        setOcrMessage(caught instanceof Error ? caught.message : "We couldn't scan this PDF. Try again or paste the text manually.");
        trackProductEvent("app_error", { pageName: "landing", errorCategory: "ocr_error" });
      }
    } finally {
      if (ocrController.current === controller) ocrController.current = null;
      setOcrProgress(null);
      setPdfState("idle");
    }
  }

  function useReadableTextOnly() {
    setPendingOcr(null);
    setOcrMessage("Using only the readable digital-text pages. Scanned pages were not included.");
    setOcrWarning("Some pages were skipped. Review the extracted text before generating.");
  }

  return (
    <>
      {!materialReady && <section className="quick-start" aria-labelledby="quick-start-heading">
        <div><span className="step-label">Start here</span><h1 id="quick-start-heading">{onboardingExperiment.variant === "direct_cta" ? "Start Studying" : "What do you want to study today?"}</h1><p>Choose one source. Buddy will guide you to your first useful result.</p></div>
        <div className="quick-start-actions">
          <button type="button" onClick={() => { onSourceSelected("pdf"); fileInput.current?.click(); }}><span className="quick-icon pdf">PDF</span><b>Upload PDF</b><small>Digital or scanned</small></button>
          <button type="button" onClick={() => { onSourceSelected("manual"); notesInput.current?.focus(); document.getElementById("workspace-heading")?.scrollIntoView({ behavior: "smooth" }); }}><span className="quick-icon notes">Aa</span><b>Paste Notes</b><small>Up to 2,000 words</small></button>
          {/* vinext can leave this client transition pending; load the recorder page directly. */}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a href="/lecture/new" onClick={() => onSourceSelected("lecture")}><span className="quick-icon lecture">●</span><b>Record Lecture</b><small>Transcribe and study</small></a>
          <button type="button" onClick={() => { onSourceSelected("sample"); onUseSample(); }}><span className="quick-icon sample">✦</span><b>Try Sample</b><small>No upload needed</small></button>
          <Link href="/buddy"><span className="quick-icon sample">✦</span><b>Ask Buddy</b><small>Chat with your material</small></Link>
        </div>
      </section>}
      <section className="hero" id="top">
        <div className="eyebrow"><span>✦</span> AI-powered study tools</div>
        <h1>Turn your notes into<br /><strong>study superpowers.</strong></h1>
        <p>Paste your notes or upload a PDF. We’ll transform them into smart flashcards and quizzes in seconds.</p>
      </section>

      <section className="workspace-card" aria-labelledby="workspace-heading">
        <div className="workspace-heading">
          <div><span className="step-label">Step 1</span><h2 id="workspace-heading">Add your study material</h2></div>
          <span className="limit-note">Notes: up to 2,000 words</span>
        </div>

        <label className="notes-label" htmlFor="notes">Your notes</label>
        <div className="textarea-wrap">
          <textarea
            ref={notesInput}
            id="notes"
            value={notes}
            onChange={(event) => { setNotes(event.target.value); clearError(); }}
            placeholder="Paste your notes here..."
            aria-describedby="word-count"
          />
          <span id="word-count" className={sourceType === "manual" && wordCount > MANUAL_WORD_LIMIT ? "word-count over" : "word-count"}>
            {sourceType === "manual" ? `${wordCount.toLocaleString()} / 2,000 words` : `${wordCount.toLocaleString()} editable words`}
          </span>
        </div>
        {sourceType === "manual" && wordCount > MANUAL_WORD_LIMIT && <p className="inline-error" role="alert">Your notes are over the 2,000-word limit. Shorten them to continue.</p>}
        {error && <p className="inline-error" role="alert"><span>!</span>{error}</p>}
        {ocrWarning && <p className="ocr-quality-warning" role="status"><span aria-hidden="true">!</span>{ocrWarning}</p>}
        {ocrMessage && !pendingOcr && <p className="ocr-success" role="status">{ocrMessage}</p>}

        <div className="divider"><span>OR</span></div>
        <input
          ref={fileInput}
          className="visually-hidden"
          type="file"
          accept="application/pdf,.pdf"
          onChange={(event) => { void readPdf(event.target.files?.[0]); event.currentTarget.value = ""; }}
        />
        <button
          className="upload-box"
          type="button"
          disabled={pdfState !== "idle"}
          onClick={() => { onSourceSelected("pdf"); fileInput.current?.click(); }}
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => { event.preventDefault(); void readPdf(event.dataTransfer.files?.[0]); }}
        >
          <span className="upload-icon" aria-hidden="true">↑</span>
          <span>
            <b>{pdfState === "reading" ? "Reading your PDF…" : pdfState === "ocr" ? "Scanning your PDF…" : pdfData?.fileName || "Upload a PDF"}</b>
            <small>{pendingOcr ? "Scanned pages detected — choose what to scan below" : pdfData ? "Text extracted — click to replace" : `PDF only · ${Math.floor(pdfLimits.maxPdfBytes / 1024 / 1024)} MB and ${pdfLimits.maxPdfPages} pages on your plan`}</small>
          </span>
          <span className="browse-label">{pdfState === "idle" ? "Browse files" : "Please wait"}</span>
        </button>
        <p className="upload-privacy">Your document is used only to create your study material. OCR runs locally in this browser; AI generation uses the configured provider.</p>

        <div className="lecture-entry">
          <span className="lecture-entry-icon" aria-hidden="true">●</span>
          <span><b>Record a lecture</b><small>Capture up to {pdfLimits.maxLectureMinutes} minutes and get an editable transcript</small></span>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a className="secondary-button link-button" href="/lecture/new">Record Lecture</a>
        </div>

        {pdfData && (
          <div className="pdf-info" aria-label="Uploaded PDF information">
            <div className="pdf-info-heading">
              <span className="pdf-file-icon" aria-hidden="true">PDF</span>
              <span><b>{pdfData.fileName}</b><small>{pdfData.pageCount} pages · approximately {pdfData.totalWordCount.toLocaleString()} words · {(pdfData.fileSize / 1024 / 1024).toFixed(1)} MB</small></span>
              <span className={pendingOcr ? "pdf-ready scan-needed" : "pdf-ready"}>{pendingOcr ? "Scan needed" : "✓ Ready"}</span>
            </div>

            {pendingOcr && (
              <div className="ocr-panel" aria-labelledby="ocr-heading">
                <div className="ocr-heading">
                  <span className="ocr-icon" aria-hidden="true">◎</span>
                  <div>
                    <b id="ocr-heading">{pendingOcr.scannedOnly ? "This PDF appears to contain scanned pages" : "Some pages appear to be scanned"}</b>
                    <p>Buddy AI can read printed text locally on this device using OCR. Your PDF is not uploaded to an OCR service.</p>
                  </div>
                </div>

                <fieldset className="ocr-options" disabled={pdfState === "ocr"}>
                  <legend>Choose what to scan</legend>
                  <label aria-label="Scan complete PDF" className={pdfStudyMode === "complete" ? "pdf-mode selected" : "pdf-mode"}>
                    <input type="radio" name="ocr-mode" value="complete" checked={pdfStudyMode === "complete"} onChange={() => { setPdfStudyMode("complete"); setOcrMessage(""); }} />
                    <span><b>Complete PDF</b><small>Scan every page that needs OCR</small></span>
                  </label>
                  <label aria-label="Scan selected pages" className={pdfStudyMode === "selected" ? "pdf-mode selected" : "pdf-mode"}>
                    <input type="radio" name="ocr-mode" value="selected" checked={pdfStudyMode === "selected"} onChange={() => { setPdfStudyMode("selected"); setOcrMessage(""); }} />
                    <span><b>Selected pages</b><small>Scan only your chosen range</small></span>
                  </label>
                  <label aria-label="Scan first 2,000 words" className={pdfStudyMode === "first-2000" ? "pdf-mode selected" : "pdf-mode"}>
                    <input type="radio" name="ocr-mode" value="first-2000" checked={pdfStudyMode === "first-2000"} onChange={() => { setPdfStudyMode("first-2000"); setOcrMessage(""); }} />
                    <span><b>First 2,000 words</b><small>Stop after approximately 2,000 extracted words</small></span>
                  </label>
                  {pdfStudyMode === "selected" && (
                    <div className="page-range ocr-page-range">
                      <label>From page<input aria-label="OCR from page" type="number" min={1} max={pdfData.pageCount} value={pageRange.start} onChange={(event) => setPageRange({ ...pageRange, start: Number(event.target.value) })} /></label>
                      <span>to</span>
                      <label>To page<input aria-label="OCR to page" type="number" min={1} max={pdfData.pageCount} value={pageRange.end} onChange={(event) => setPageRange({ ...pageRange, end: Number(event.target.value) })} /></label>
                      {rangeInvalid && <p role="alert">Choose pages between 1 and {pdfData.pageCount}.</p>}
                    </div>
                  )}
                </fieldset>

                {ocrOverLimit && <p className="ocr-limit" role="alert">This selection has {ocrTargetCount} scanned pages. Your {usageSummary?.planLabel || "Guest"} plan can scan up to {pdfLimits.maxOcrPagesPerPdf} pages at a time. Choose a smaller range or <Link prefetch={false} href="/pricing?source=pdf_limit&returnTo=%2F">view Pro</Link>.</p>}
                {pdfStudyMode === "first-2000" && <p className="ocr-mode-note">OCR will read pages in order and stop when it reaches 2,000 words or your {pdfLimits.maxOcrPagesPerPdf}-page scan limit.</p>}
                {ocrMessage && pendingOcr && <p className={/couldn't|limit|cancelled/i.test(ocrMessage) ? "ocr-limit" : "ocr-mode-note"} role="status">{ocrMessage}</p>}

                {pdfState === "ocr" && ocrProgress ? (
                  <div className="ocr-progress" aria-live="polite">
                    <span className="ocr-progress-spinner" aria-hidden="true" />
                    <div><b>{ocrProgress.stage === "preparing" ? "Preparing scanned PDF…" : `Reading page ${ocrProgress.pageNumber} of ${pdfData.pageCount}…`}</b><small>{ocrProgress.stage === "preparing" ? "Starting the local OCR reader" : `Scanned page ${ocrProgress.current} of up to ${ocrProgress.total}`}</small></div>
                    <button type="button" className="text-button" onClick={() => ocrController.current?.abort()}>Cancel</button>
                  </div>
                ) : (
                  <div className="ocr-actions">
                    <button type="button" className="primary-button" disabled={rangeInvalid || ocrOverLimit} onClick={() => void scanPdf()}>{ocrMessage ? "Try Again" : "Scan PDF"}</button>
                    {!pendingOcr.scannedOnly && <button type="button" className="text-button" onClick={useReadableTextOnly}>Use readable text only</button>}
                    <small>{pdfStudyMode === "first-2000" ? `Up to ${pdfLimits.maxOcrPagesPerPdf} scanned pages` : `${ocrTargetCount} page${ocrTargetCount === 1 ? "" : "s"} need OCR`}</small>
                  </div>
                )}
              </div>
            )}

            {isLargePdf && !pendingOcr && (
              <fieldset className="pdf-options">
                <legend>How should we study this PDF?</legend>
                <label aria-label="Study complete PDF" className={pdfStudyMode === "complete" ? "pdf-mode selected" : "pdf-mode"}>
                  <input type="radio" name="pdf-mode" value="complete" checked={pdfStudyMode === "complete"} onChange={() => { setPdfStudyMode("complete"); clearError(); }} />
                  <span><b>Study complete PDF</b><small>Process all {pdfData.pageCount} pages in focused sections</small></span>
                </label>
                <label aria-label="Study selected pages" className={pdfStudyMode === "selected" ? "pdf-mode selected" : "pdf-mode"}>
                  <input type="radio" name="pdf-mode" value="selected" checked={pdfStudyMode === "selected"} onChange={() => { setPdfStudyMode("selected"); clearError(); }} />
                  <span><b>Study selected pages</b><small>Choose one continuous page range</small></span>
                </label>
                {pdfStudyMode === "selected" && (
                  <div className="page-range">
                    <label>From page<input aria-label="From page" type="number" min={1} max={pdfData.pageCount} value={pageRange.start} onChange={(event) => setPageRange({ ...pageRange, start: Number(event.target.value) })} /></label>
                    <span>to</span>
                    <label>To page<input aria-label="To page" type="number" min={1} max={pdfData.pageCount} value={pageRange.end} onChange={(event) => setPageRange({ ...pageRange, end: Number(event.target.value) })} /></label>
                    {rangeInvalid && <p role="alert">Choose pages between 1 and {pdfData.pageCount}.</p>}
                  </div>
                )}
                <label aria-label="Use first 2,000 words" className={pdfStudyMode === "first-2000" ? "pdf-mode selected" : "pdf-mode"}>
                  <input type="radio" name="pdf-mode" value="first-2000" checked={pdfStudyMode === "first-2000"} onChange={() => { setPdfStudyMode("first-2000"); clearError(); }} />
                  <span><b>Use first 2,000 words</b><small>Intentionally use only the beginning of the PDF</small></span>
                </label>
                {pdfStudyMode === "first-2000" && <p className="pdf-mode-note">Only the first 2,000 of {pdfData.totalWordCount.toLocaleString()} words will be used.</p>}
                <p className="pdf-original-note">Page-based modes use the original extracted PDF content. The text above remains editable for review.</p>
              </fieldset>
            )}
          </div>
        )}

        <div className="action-label"><span className="step-label">Step 2</span><b>Choose how you want to study</b></div>
        <div className={usageSummary?.limitReached ? "usage-meter limit-reached" : usageSummary?.nearLimit ? "usage-meter near-limit" : "usage-meter"} aria-live="polite">
          {usageLoading ? (
            <span className="usage-loading">Checking daily AI usage…</span>
          ) : usageSummary ? (
            <>
              <div className="usage-meter-heading">
                <span><b>{usageSummary.planLabel}</b> · {usageSummary.remaining} AI generation{usageSummary.remaining === 1 ? "" : "s"} remaining today</span>
                <span>{usageSummary.used}/{usageSummary.limit} used</span>
              </div>
              <div className="usage-progress" aria-label={`${usageSummary.used} of ${usageSummary.limit} daily AI generations used`}>
                <span style={{ width: `${Math.min(100, (usageSummary.used / usageSummary.limit) * 100)}%` }} />
              </div>
              {usageSummary.limitReached ? (
                <p>You’ve used today’s {usageSummary.planLabel} AI allowance. Your notes and saved material are still available. It resets at 00:00 UTC. <Link prefetch={false} href="/pricing?source=generation_limit&returnTo=%2F" onClick={() => trackProductEvent("upgrade_cta_clicked", { plan: usageSummary.plan, eventContext: "generation_limit" })}>{usageSummary.plan === "guest" ? "Create a free account" : "View Pro"}</Link></p>
              ) : usageSummary.nearLimit ? (
                <p>You have {usageSummary.remaining} AI generation{usageSummary.remaining === 1 ? "" : "s"} left today. <Link prefetch={false} href="/pricing">View plan limits</Link></p>
              ) : null}
            </>
          ) : (
            <span className="usage-loading">Daily usage will be checked when you generate.</span>
          )}
        </div>
        <GenerationControls settings={generationSettings} isLargePdf={isLargePdf} onChange={(next) => { setGenerationSettings(next); clearError(); }} />
        <div className="action-grid">
          <button type="button" disabled={invalid} onClick={() => onGenerate("flashcards")} className="action-card flashcard-action">
            <span className="action-icon" aria-hidden="true">▣</span><span><b>Generate Flashcards</b><small>Quick recall &amp; active review</small></span><span aria-hidden="true">→</span>
          </button>
          <button type="button" disabled={invalid} onClick={() => onGenerate("quiz")} className="action-card quiz-action">
            <span className="action-icon" aria-hidden="true">✓</span><span><b>Generate Quiz</b><small>Test your understanding</small></span><span aria-hidden="true">→</span>
          </button>
        </div>
      </section>

      <section className="trust-row" aria-label="Product benefits">
        <span><i>⚡</i><b>Instant generation</b><small>Ready in seconds</small></span>
        <span><i>◎</i><b>Privacy first</b><small>You control what gets saved</small></span>
        <span><i>✦</i><b>Built for focus</b><small>No clutter, just learning</small></span>
      </section>
    </>
  );
}
