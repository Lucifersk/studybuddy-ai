"use client";

import { useEffect, useRef, useState } from "react";

type Passage = { start: number; end: number; text: string; pageNumbers?: number[] };
type TutorMessage = { id: string; role: "user" | "assistant"; content: string; materialCoverage?: "supported" | "partly_supported" | "not_covered"; passages?: Passage[] };

const starters = [
  "What is the main idea of this material?",
  "Explain a key concept in simple words.",
  "Write an answer in 50 words.",
];

function coverageLabel(value?: TutorMessage["materialCoverage"]) {
  if (value === "supported") return "Based on your material";
  if (value === "not_covered") return "Not covered in the material · general explanation";
  if (value === "partly_supported") return "Uses your material with added explanation";
  return "";
}

export function StudySetTutorPanel({ studySetId, sourceType, signInPath }: { studySetId: string; sourceType: string; signInPath: string }) {
  const storageKey = `buddy-ai:study-tutor:${studySetId}`;
  const [messages, setMessages] = useState<TutorMessage[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const [question, setQuestion] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const stored = sessionStorage.getItem(storageKey);
        if (stored) {
          const parsed = JSON.parse(stored) as unknown;
          if (Array.isArray(parsed)) setMessages(parsed.filter((item): item is TutorMessage => Boolean(item && typeof item === "object" && (item.role === "user" || item.role === "assistant") && typeof item.content === "string")).slice(-40));
        }
      } catch { /* A broken local conversation can safely start fresh. */ }
      setHydrated(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [storageKey]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      if (messages.length) sessionStorage.setItem(storageKey, JSON.stringify(messages));
      else sessionStorage.removeItem(storageKey);
    } catch { /* Keep the current chat usable if browser storage is full. */ }
  }, [hydrated, messages, storageKey]);

  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [messages, loading]);

  async function sendQuestion(value = question) {
    const clean = value.trim();
    if (!clean || loading) return;
    const priorMessages = messages.map(({ role, content }) => ({ role, content }));
    const userMessage: TutorMessage = { id: crypto.randomUUID(), role: "user", content: clean };
    setMessages((current) => [...current, userMessage]);
    setQuestion(""); setError(""); setLoading(true);
    try {
      const response = await fetch(`/api/study-sets/${encodeURIComponent(studySetId)}/tutor`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId: crypto.randomUUID(), question: clean, history: priorMessages }),
      });
      const body = await response.json().catch(() => ({})) as { answer?: string; materialCoverage?: TutorMessage["materialCoverage"]; passages?: Passage[]; message?: string; error?: string };
      if (response.status === 401) { window.location.assign(signInPath); return; }
      if (!response.ok || !body.answer) throw new Error(body.message || body.error || "Buddy couldn't answer that question.");
      setMessages((current) => [...current, {
        id: crypto.randomUUID(), role: "assistant", content: body.answer!,
        materialCoverage: body.materialCoverage, passages: body.passages || [],
      }]);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Buddy couldn't answer that question. Try again.");
    } finally { setLoading(false); }
  }

  return (
    <section className="study-tutor-card" aria-labelledby="study-tutor-heading">
      <div className="study-tutor-heading">
        <div><span className="step-label">Ask questions</span><h2 id="study-tutor-heading">Chat with your material</h2><p>Ask anything about these notes or this PDF. Request a format or answer length, such as “explain Java in 50 words.”</p></div>
        {messages.length > 0 && <button className="text-button" type="button" onClick={() => setMessages([])} disabled={loading}>New chat</button>}
      </div>
      <div className="study-tutor-thread" aria-live="polite">
        {!messages.length && <div className="study-tutor-welcome"><b>What would you like to understand?</b><div className="study-tutor-starters">{starters.map((starter) => <button type="button" key={starter} onClick={() => void sendQuestion(starter)} disabled={loading}>{starter}</button>)}</div></div>}
        {messages.map((message) => <article className={`study-tutor-message ${message.role}`} key={message.id}>
          <span className="study-tutor-speaker">{message.role === "user" ? "You" : "Buddy"}</span>
          <p>{message.content}</p>
          {message.role === "assistant" && <>
            {coverageLabel(message.materialCoverage) && <small className="study-tutor-coverage">{coverageLabel(message.materialCoverage)}</small>}
            {!!message.passages?.length && <details className="study-tutor-sources"><summary>Relevant passages from your material</summary>{message.passages.map((passage, index) => <blockquote key={`${passage.start}-${index}`}>{passage.pageNumbers?.length ? <small>{passage.pageNumbers.length === 1 ? `PDF page ${passage.pageNumbers[0]}` : `PDF pages ${passage.pageNumbers.join(", ")}`}</small> : sourceType === "pdf" ? <small>PDF page reference unavailable for this saved set</small> : null}{passage.text}</blockquote>)}</details>}
          </>}
        </article>)}
        {loading && <div className="study-tutor-pending" role="status"><i /> Buddy is thinking…</div>}
        <div ref={bottomRef} />
      </div>
      {error && <p className="study-tutor-error" role="alert">{error}</p>}
      <form className="study-tutor-composer" onSubmit={(event) => { event.preventDefault(); void sendQuestion(); }}>
        <textarea value={question} onChange={(event) => setQuestion(event.target.value)} maxLength={3_000} rows={3} placeholder="Ask a question about your study material…" aria-label="Ask a question about your study material" />
        <div><small>Ask follow-ups or specify the answer length.</small><button className="primary-button" type="submit" disabled={!question.trim() || loading}>Send</button></div>
      </form>
    </section>
  );
}
