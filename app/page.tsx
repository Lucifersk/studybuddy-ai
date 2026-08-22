"use client";

import { useState } from "react";
import { FlashcardScreen } from "./components/FlashcardScreen";
import { InputScreen } from "./components/InputScreen";
import { LoadingScreen } from "./components/LoadingScreen";
import { QuizScreen } from "./components/QuizScreen";
import { ResultsScreen } from "./components/ResultsScreen";
import type { Flashcard, QuizQuestion, StudyMode } from "./types";
import { generateStudyMaterial } from "./utils/aiClient";

type Screen = "input" | "loading" | "flashcards" | "quiz" | "results";

export default function Home() {
  const [screen, setScreen] = useState<Screen>("input");
  const [notes, setNotes] = useState("");
  const [mode, setMode] = useState<StudyMode>("flashcards");
  const [flashcards, setFlashcards] = useState<Flashcard[]>([]);
  const [quiz, setQuiz] = useState<QuizQuestion[]>([]);
  const [answers, setAnswers] = useState<number[]>([]);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [source, setSource] = useState<"ai" | "smart-fallback">("smart-fallback");

  async function generate(nextMode: StudyMode) {
    setMode(nextMode);
    setError("");
    setScreen("loading");
    try {
      const result = await generateStudyMaterial(notes, nextMode);
      setSource(result.source);
      if (nextMode === "flashcards") {
        setFlashcards(result.items as Flashcard[]);
        setScreen("flashcards");
      } else {
        setQuiz(result.items as QuizQuestion[]);
        setScreen("quiz");
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Something went wrong generating your study material. Try again or shorten your notes.");
      setScreen("input");
    }
  }

  function startOver(clear = false) {
    setScreen("input");
    setError("");
    setAnswers([]);
    if (clear) {
      setNotes("");
      setFlashcards([]);
      setQuiz([]);
    }
  }

  return (
    <main className="app-shell">
      <nav className="topbar" aria-label="Primary navigation">
        <button className="brand" onClick={() => startOver(false)} aria-label="StudyBuddy AI home">
          <span className="brand-mark" aria-hidden="true">S</span><span>StudyBuddy <em>AI</em></span>
        </button>
        <span className="session-pill"><i /> Private session</span>
      </nav>

      {screen === "input" && <InputScreen notes={notes} setNotes={setNotes} onGenerate={generate} error={error} clearError={() => setError("")} onError={setError} />}
      {screen === "loading" && <LoadingScreen mode={mode} />}
      {screen === "flashcards" && <FlashcardScreen cards={flashcards} onStartOver={() => startOver(false)} />}
      {screen === "quiz" && <QuizScreen key={attempt} questions={quiz} onComplete={(nextAnswers) => { setAnswers(nextAnswers); setScreen("results"); }} onStartOver={() => startOver(false)} />}
      {screen === "results" && <ResultsScreen questions={quiz} answers={answers} onRetry={() => { setAttempt((value) => value + 1); setScreen("quiz"); }} onNewNotes={() => startOver(true)} />}

      {screen !== "input" && screen !== "loading" && (
        <p className="generation-source">{source === "ai" ? "✦ Generated with AI" : "✦ Smart study mode"} · Nothing is saved</p>
      )}
    </main>
  );
}
