"use client";

import { useRef, useState } from "react";
import type { ExtractedPdf, GenerationSettings, MaterialSource, PageRange, PdfStudyMode, StudyMode } from "../types";
import { generationSettingsError } from "../utils/generationSettings";
import { extractTextFromPdf } from "../utils/pdfExtractor";
import { countWords, MANUAL_WORD_LIMIT } from "../utils/studyMaterial";
import { GenerationControls } from "./GenerationControls";

type Props = {
  notes: string;
  setNotes: (notes: string) => void;
  sourceType: MaterialSource;
  pdfData: ExtractedPdf | null;
  pdfStudyMode: PdfStudyMode;
  setPdfStudyMode: (mode: PdfStudyMode) => void;
  pageRange: PageRange;
  setPageRange: (range: PageRange) => void;
  onPdfCleared: () => void;
  onPdfExtracted: (pdf: ExtractedPdf) => void;
  onGenerate: (mode: StudyMode) => void;
  generationSettings: GenerationSettings;
  setGenerationSettings: (settings: GenerationSettings) => void;
  error: string;
  clearError: () => void;
  onError: (message: string) => void;
};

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
}: Props) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [pdfState, setPdfState] = useState<"idle" | "reading">("idle");
  const wordCount = countWords(notes);
  const isLargePdf = sourceType === "pdf" && Boolean(pdfData && pdfData.totalWordCount > MANUAL_WORD_LIMIT);
  const rangeInvalid = Boolean(pdfData && pdfStudyMode === "selected" && (
    !Number.isInteger(pageRange.start) || !Number.isInteger(pageRange.end) || pageRange.start < 1 || pageRange.end < pageRange.start || pageRange.end > pdfData.pageCount
  ));
  const materialReady = isLargePdf ? Boolean(pdfData && pdfData.totalWordCount >= 5) : wordCount >= 5;
  const settingsInvalid = Boolean(generationSettingsError(generationSettings));
  const invalid = !materialReady || pdfState === "reading" || rangeInvalid || settingsInvalid || (sourceType === "manual" && wordCount > MANUAL_WORD_LIMIT);

  async function readPdf(file?: File) {
    if (!file) return;
    clearError();
    if (file.type && file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
      onError("Please choose a PDF file.");
      return;
    }
    setNotes("");
    onPdfCleared();
    setPdfState("reading");
    try {
      const extracted = await extractTextFromPdf(file);
      setNotes(extracted.combinedText);
      onPdfExtracted(extracted);
    } catch (caught) {
      const message = caught instanceof Error && /^(This PDF|This looks)/.test(caught.message)
        ? caught.message
        : "Couldn't read this PDF, try pasting text instead.";
      onError(message);
    } finally {
      setPdfState("idle");
    }
  }

  return (
    <>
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
          onClick={() => fileInput.current?.click()}
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => { event.preventDefault(); void readPdf(event.dataTransfer.files?.[0]); }}
        >
          <span className="upload-icon" aria-hidden="true">↑</span>
          <span>
            <b>{pdfState === "reading" ? "Reading your PDF…" : pdfData?.fileName || "Upload a PDF"}</b>
            <small>{pdfData ? "Text extracted — click to replace" : "PDF only · maximum 15 MB and 100 pages"}</small>
          </span>
          <span className="browse-label">{pdfState === "reading" ? "Please wait" : "Browse files"}</span>
        </button>

        {pdfData && (
          <div className="pdf-info" aria-label="Uploaded PDF information">
            <div className="pdf-info-heading">
              <span className="pdf-file-icon" aria-hidden="true">PDF</span>
              <span><b>{pdfData.fileName}</b><small>{pdfData.pageCount} pages · approximately {pdfData.totalWordCount.toLocaleString()} words · {(pdfData.fileSize / 1024 / 1024).toFixed(1)} MB</small></span>
              <span className="pdf-ready">✓ Ready</span>
            </div>

            {isLargePdf && (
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
        <span><i>◎</i><b>Privacy first</b><small>Nothing is saved</small></span>
        <span><i>✦</i><b>Built for focus</b><small>No clutter, just learning</small></span>
      </section>
    </>
  );
}
