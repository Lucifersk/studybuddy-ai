"use client";

import { useRef, useState } from "react";
import type { StudyMode } from "../types";
import { extractTextFromPdf } from "../utils/pdfExtractor";

type Props = {
  notes: string;
  setNotes: (notes: string) => void;
  onGenerate: (mode: StudyMode) => void;
  error: string;
  clearError: () => void;
  onError: (message: string) => void;
};

export function InputScreen({ notes, setNotes, onGenerate, error, clearError, onError }: Props) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [pdfState, setPdfState] = useState<"idle" | "reading">("idle");
  const [pdfName, setPdfName] = useState("");
  const wordCount = notes.trim() ? notes.trim().split(/\s+/).length : 0;
  const invalid = wordCount < 5 || wordCount > 2000 || pdfState === "reading";

  async function readPdf(file?: File) {
    if (!file) return;
    clearError();
    setPdfName(file.name);
    setPdfState("reading");
    try {
      const text = await extractTextFromPdf(file);
      setNotes(text);
    } catch {
      setPdfName("");
      onError("Couldn't read this PDF, try pasting text instead.");
    } finally {
      setPdfState("idle");
    }
  }

  async function handleFile(file?: File) { await readPdf(file); }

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
          <span className="limit-note">Up to 2,000 words</span>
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
          <span id="word-count" className={wordCount > 2000 ? "word-count over" : "word-count"}>{wordCount.toLocaleString()} / 2,000 words</span>
        </div>
        {wordCount > 2000 && <p className="inline-error" role="alert">Your notes are over the 2,000-word limit. Shorten them to continue.</p>}
        {error && <p className="inline-error" role="alert"><span>!</span>{error}</p>}

        <div className="divider"><span>OR</span></div>
        <input
          ref={fileInput}
          className="visually-hidden"
          type="file"
          accept="application/pdf,.pdf"
          onChange={(event) => handleFile(event.target.files?.[0])}
        />
        <button
          className="upload-box"
          type="button"
          onClick={() => fileInput.current?.click()}
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => { event.preventDefault(); handleFile(event.dataTransfer.files?.[0]); }}
        >
          <span className="upload-icon" aria-hidden="true">↑</span>
          <span>
            <b>{pdfState === "reading" ? "Reading your PDF…" : pdfName || "Upload a PDF"}</b>
            <small>{pdfName ? "Text extracted — click to replace" : "Drop your file here or click to browse"}</small>
          </span>
          <span className="browse-label">{pdfState === "reading" ? "Please wait" : "Browse files"}</span>
        </button>

        <div className="action-label"><span className="step-label">Step 2</span><b>Choose how you want to study</b></div>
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
