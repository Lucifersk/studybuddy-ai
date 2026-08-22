"use client";

import { useState, type ReactNode } from "react";
import type { QuizQuestion } from "../types";

type Props = {
  questions: QuizQuestion[];
  onComplete: (answers: number[]) => void;
  onStartOver: () => void;
  savePanel?: ReactNode;
  startOverLabel?: string;
};

export function QuizScreen({ questions, onComplete, onStartOver, savePanel, startOverLabel = "Start over" }: Props) {
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<number[]>(Array(questions.length).fill(-1));
  const selected = answers[index];

  function choose(optionIndex: number) {
    const next = [...answers];
    next[index] = optionIndex;
    setAnswers(next);
  }

  return (
    <section className="study-screen quiz-screen">
      <header className="study-header">
        <div><span className="step-label">Knowledge check</span><h1>Put your learning to the test</h1></div>
        <button className="text-button" onClick={onStartOver}>↙ {startOverLabel}</button>
      </header>
      {savePanel}
      <div className="progress-meta"><span>Question {index + 1} of {questions.length}</span><span>{Math.round(((index + 1) / questions.length) * 100)}% complete</span></div>
      <div className="progress-track"><i style={{ width: `${((index + 1) / questions.length) * 100}%` }} /></div>

      <div className="quiz-card">
        <span className="question-number">{String(index + 1).padStart(2, "0")}</span>
        <h2>{questions[index].question}</h2>
        <div className="options" role="radiogroup" aria-label="Answer options">
          {questions[index].options.map((option, optionIndex) => (
            <button
              key={optionIndex}
              type="button"
              role="radio"
              aria-checked={selected === optionIndex}
              className={selected === optionIndex ? "option selected" : "option"}
              onClick={() => choose(optionIndex)}
            >
              <span>{String.fromCharCode(65 + optionIndex)}</span><b>{option}</b><i>{selected === optionIndex ? "✓" : ""}</i>
            </button>
          ))}
        </div>
      </div>

      <div className="quiz-nav">
        <button className="secondary-button" onClick={() => setIndex(index - 1)} disabled={index === 0}>← Previous</button>
        {index === questions.length - 1 ? (
          <button className="primary-button" onClick={() => onComplete(answers)} disabled={selected < 0}>Submit quiz <span>✓</span></button>
        ) : (
          <button className="primary-button" onClick={() => setIndex(index + 1)} disabled={selected < 0}>Next question <span>→</span></button>
        )}
      </div>
    </section>
  );
}
