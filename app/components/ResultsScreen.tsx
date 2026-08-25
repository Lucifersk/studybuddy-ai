"use client";

import type { QuizQuestion } from "../types";
import { PostStudyNextAction } from "./PostStudyNextAction";

type Props = {
  questions: QuizQuestion[];
  answers: number[];
  onRetry: () => void;
  onNewNotes: () => void;
  onBackToSet?: () => void;
  persistenceMessage?: string;
  persistenceWarning?: boolean;
  showNextAction?: boolean;
};

export function ResultsScreen({ questions, answers, onRetry, onNewNotes, onBackToSet, persistenceMessage, persistenceWarning, showNextAction = false }: Props) {
  const score = questions.reduce((total, question, index) => total + (question.correctIndex === answers[index] ? 1 : 0), 0);
  const percentage = Math.round((score / questions.length) * 100);
  const message = percentage >= 80 ? "Excellent work!" : percentage >= 60 ? "Nice progress!" : "Keep going — you’re learning!";

  return (
    <section className="results-screen">
      <div className="score-card">
        <div className="score-ring" style={{ "--score": `${percentage * 3.6}deg` } as React.CSSProperties}>
          <span><b>{percentage}%</b><small>Your score</small></span>
        </div>
        <div><span className="step-label">Quiz complete</span><h1>{message}</h1><p>You got <strong>{score} of {questions.length}</strong> questions correct.</p></div>
      </div>

      <div className="result-actions">
        <button className="primary-button" onClick={() => document.querySelector(".answer-review")?.scrollIntoView({ behavior: "smooth" })}>Review answers ↓</button>
        <button className="secondary-button" onClick={onRetry}>↻ Retry quiz</button>
        {onBackToSet && <button className="secondary-button" onClick={onBackToSet}>← Back to set</button>}
        <button className="secondary-button" onClick={onNewNotes}>＋ Try new notes</button>
      </div>
      {persistenceMessage && <p className={persistenceWarning ? "attempt-message warning" : "attempt-message"} role={persistenceWarning ? "alert" : "status"}>{persistenceMessage}</p>}
      {showNextAction && <PostStudyNextAction completedMessage={`Quiz complete · ${percentage}%`} />}

      <div className="answer-review">
        <div className="review-heading"><div><span className="step-label">Answer review</span><h2>See what you’ve mastered</h2></div><span><i className="legend-correct" /> Correct <i className="legend-wrong" /> Needs review</span></div>
        {questions.map((question, index) => {
          const correct = question.correctIndex === answers[index];
          return (
            <article className={`answer-item ${correct ? "correct" : "wrong"}`} key={index}>
              <span className="result-mark">{correct ? "✓" : "×"}</span>
              <div>
                <small>Question {index + 1}</small>
                <h3>{question.question}</h3>
                <p className="your-answer">Your answer: <b>{answers[index] >= 0 ? question.options[answers[index]] : "No answer"}</b></p>
                {!correct && <p className="correct-answer">Correct answer: <b>{question.options[question.correctIndex]}</b></p>}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
