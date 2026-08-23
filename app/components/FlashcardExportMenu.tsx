"use client";

import { useRef, useState } from "react";
import type { ExportFlashcard, FlashcardExportFormat } from "../utils/exportFlashcards";
import { createFlashcardExport, downloadFlashcardExport } from "../utils/exportFlashcards";

type Props = {
  title: string;
  flashcards: readonly ExportFlashcard[];
};

type Feedback = { kind: "success" | "error"; message: string } | null;

export function FlashcardExportMenu({ title, flashcards }: Props) {
  const [busy, setBusy] = useState<FlashcardExportFormat | null>(null);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const busyRef = useRef(false);
  const detailsRef = useRef<HTMLDetailsElement>(null);

  async function prepare(format: FlashcardExportFormat) {
    if (busyRef.current) return;
    if (!flashcards.length) {
      setFeedback({ kind: "error", message: "This study set doesn't contain any flashcards to export." });
      return;
    }

    busyRef.current = true;
    setBusy(format);
    setFeedback(null);

    try {
      await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
      downloadFlashcardExport(createFlashcardExport(title, flashcards, format));
      detailsRef.current?.removeAttribute("open");
      setFeedback({
        kind: "success",
        message: format === "csv"
          ? `CSV export ready with ${flashcards.length} flashcards.`
          : `Anki export ready with ${flashcards.length} flashcards. In Anki, import the file and map Front to Front and Back to Back.`,
      });
    } catch {
      setFeedback({ kind: "error", message: "We couldn't prepare this export. Please try again." });
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  }

  if (!flashcards.length) {
    return (
      <div className="flashcard-export empty">
        <button type="button" className="secondary-button" disabled>Export flashcards</button>
        <p role="status">No flashcards to export.</p>
      </div>
    );
  }

  return (
    <div className="flashcard-export">
      <details ref={detailsRef} className="export-menu">
        <summary className="secondary-button" aria-label={`Export flashcards from ${title}`}>
          {busy ? "Preparing export…" : "Export flashcards"}<span aria-hidden="true">⌄</span>
        </summary>
        <div className="export-options" role="group" aria-label="Choose export format">
          <button type="button" disabled={busy !== null} onClick={() => void prepare("csv")}>
            <b>{busy === "csv" ? "Preparing CSV…" : "Export as CSV"}</b>
            <small>Deck, Question, Answer</small>
          </button>
          <button type="button" disabled={busy !== null} onClick={() => void prepare("anki")}>
            <b>{busy === "anki" ? "Preparing Anki file…" : "Export for Anki"}</b>
            <small>UTF-8 · Tab-separated Front + Back</small>
          </button>
        </div>
      </details>
      {feedback && <p className={`export-feedback ${feedback.kind}`} role={feedback.kind === "error" ? "alert" : "status"}>{feedback.message}</p>}
    </div>
  );
}
