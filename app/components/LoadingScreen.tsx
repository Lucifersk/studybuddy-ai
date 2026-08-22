"use client";

import { useEffect, useState } from "react";
import type { PdfProcessingProgress, StudyMode } from "../types";

export function LoadingScreen({ mode, progress }: { mode: StudyMode; progress?: PdfProcessingProgress | null }) {
  const messages = mode === "flashcards"
    ? ["Reading your notes…", "Finding the key concepts…", "Building your flashcards…"]
    : ["Reading your notes…", "Finding the key concepts…", "Writing thoughtful questions…"];
  const [index, setIndex] = useState(0);
  const headline = progress?.stage === "preparing"
    ? "Preparing your PDF…"
    : progress?.stage === "processing"
      ? `Processing section ${progress.current} of ${progress.total}`
      : progress?.stage === "combining"
        ? "Combining your study material…"
        : messages[index];
  const supportingText = progress?.stage === "processing"
    ? "Sections are processed one at a time for reliable, complete coverage."
    : progress?.stage === "combining"
      ? "Removing duplicate questions and balancing coverage across the PDF."
      : "We’re turning your material into a focused study session.";

  useEffect(() => {
    const timer = window.setInterval(() => setIndex((value) => (value + 1) % messages.length), 1500);
    return () => window.clearInterval(timer);
  }, [messages.length]);

  return (
    <section className="loading-screen" aria-live="polite">
      <div className="loader-orbit"><span>✦</span></div>
      <p className="step-label">Buddy AI is thinking</p>
      <h1>{headline}</h1>
      <p>{supportingText}</p>
      {progress && progress.total > 0 && (
        <div className="loading-progress" aria-label={`${progress.current} of ${progress.total} sections processed`}>
          <i style={{ width: `${progress.stage === "combining" ? 100 : ((progress.current - 1) / progress.total) * 100}%` }} />
        </div>
      )}
      <div className="loading-dots"><i /><i /><i /></div>
    </section>
  );
}
