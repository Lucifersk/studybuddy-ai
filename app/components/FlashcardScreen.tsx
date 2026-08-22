"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Flashcard } from "../types";

type Props = { cards: Flashcard[]; onStartOver: () => void; savePanel?: ReactNode; startOverLabel?: string; };

export function FlashcardScreen({ cards, onStartOver, savePanel, startOverLabel = "Start over" }: Props) {
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [known, setKnown] = useState<Set<number>>(new Set());
  const [unknown, setUnknown] = useState<Set<number>>(new Set());
  const touchStart = useRef<number | null>(null);

  function go(next: number) {
    setIndex(Math.max(0, Math.min(cards.length - 1, next)));
    setFlipped(false);
  }
  function mark(result: "known" | "unknown") {
    const target = result === "known" ? known : unknown;
    const opposite = result === "known" ? unknown : known;
    const updateTarget = new Set(target).add(index);
    const updateOpposite = new Set(opposite);
    updateOpposite.delete(index);
    if (result === "known") { setKnown(updateTarget); setUnknown(updateOpposite); }
    else { setUnknown(updateTarget); setKnown(updateOpposite); }
    if (index < cards.length - 1) window.setTimeout(() => go(index + 1), 180);
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === " ") { event.preventDefault(); setFlipped((value) => !value); }
      if (event.key === "ArrowLeft") go(index - 1);
      if (event.key === "ArrowRight") go(index + 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <section className="study-screen">
      <header className="study-header">
        <div><span className="step-label">Flashcard review</span><h1>Master the key ideas</h1></div>
        <button className="text-button" onClick={onStartOver}>↙ {startOverLabel}</button>
      </header>
      {savePanel}
      <div className="progress-meta"><span>Card {index + 1} of {cards.length}</span><span>{known.size} known · {unknown.size} to review</span></div>
      <div className="progress-track"><i style={{ width: `${((index + 1) / cards.length) * 100}%` }} /></div>

      <button
        type="button"
        className={`flip-card${flipped ? " is-flipped" : ""}`}
        onClick={() => setFlipped(!flipped)}
        onTouchStart={(event) => { touchStart.current = event.touches[0].clientX; }}
        onTouchEnd={(event) => {
          if (touchStart.current === null) return;
          const distance = event.changedTouches[0].clientX - touchStart.current;
          if (Math.abs(distance) > 55) go(index + (distance < 0 ? 1 : -1));
          touchStart.current = null;
        }}
        aria-label={flipped ? "Showing answer. Activate to see question." : "Showing question. Activate to reveal answer."}
      >
        <span className="flip-card-inner">
          <span className="card-face card-front"><small>Question</small><b>{cards[index].question}</b><em>Tap to reveal the answer <span>↻</span></em></span>
          <span className="card-face card-back"><small>Answer</small><b>{cards[index].answer}</b><em>Tap to see the question <span>↻</span></em></span>
        </span>
      </button>

      <div className="review-actions">
        <button className="review-button unknown" onClick={() => mark("unknown")}><span>×</span>I didn’t know it</button>
        <button className="review-button known" onClick={() => mark("known")}><span>✓</span>I knew it</button>
      </div>
      <div className="card-nav">
        <button onClick={() => go(index - 1)} disabled={index === 0} aria-label="Previous card">←</button>
        <span>{cards.map((_, cardIndex) => <i key={cardIndex} className={cardIndex === index ? "active" : known.has(cardIndex) ? "done" : ""} />)}</span>
        <button onClick={() => go(index + 1)} disabled={index === cards.length - 1} aria-label="Next card">→</button>
      </div>
      <p className="keyboard-hint">Tip: use ← → to navigate and Space to flip</p>
    </section>
  );
}
