"use client";

import { useEffect, useState } from "react";
import type { StudyMode } from "../types";

export function LoadingScreen({ mode }: { mode: StudyMode }) {
  const messages = mode === "flashcards"
    ? ["Reading your notes…", "Finding the key concepts…", "Building your flashcards…"]
    : ["Reading your notes…", "Finding the key concepts…", "Writing thoughtful questions…"];
  const [index, setIndex] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => setIndex((value) => (value + 1) % messages.length), 1500);
    return () => window.clearInterval(timer);
  }, [messages.length]);

  return (
    <section className="loading-screen" aria-live="polite">
      <div className="loader-orbit"><span>✦</span></div>
      <p className="step-label">StudyBuddy is thinking</p>
      <h1>{messages[index]}</h1>
      <p>We’re turning your material into a focused study session.</p>
      <div className="loading-dots"><i /><i /><i /></div>
    </section>
  );
}
