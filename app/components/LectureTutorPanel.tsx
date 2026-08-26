"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import type { LectureChapter } from "../services/lectureChapterTypes";
import type { LectureConversationDetail, LectureConversationSummary, LectureTutorIndexStatus, LectureTutorMessage, LectureTutorScope, LectureTutorSourceRef } from "../services/lectureTutorTypes";
import { askLectureTutorRequest, deleteLectureConversationRequest, loadLectureConversationRequest, loadLectureTutorRequest, TranscriptionRequestError, updateLectureTutorIndexRequest } from "../services/lectureClient";
import type { PlanType } from "../utils/planConfig";
import { trackProductEvent } from "../utils/productAnalytics";

type Props = {
  lectureId: string;
  chapters: LectureChapter[];
  chaptersStale: boolean;
  initialChapterId?: string | null;
  initialQuestion?: string;
  onOpenSource: (source: Pick<LectureTutorSourceRef, "startTextOffset" | "endTextOffset">) => void;
};

function timeLabel(seconds: number | null) {
  if (seconds === null) return "";
  const value = Math.max(0, Math.floor(seconds));
  return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, "0")}`;
}

function TutorMessage({ message, onOpenSource }: { message: LectureTutorMessage; onOpenSource: Props["onOpenSource"] }) {
  return <article className={`tutor-message ${message.role}`} aria-label={message.role === "assistant" ? "Buddy response" : "Your message"}>
    <span className="tutor-message-role">{message.role === "assistant" ? "B" : "You"}</span>
    <div className="tutor-message-body"><div className="tutor-message-copy">{message.content}</div>
      {message.sources.length > 0 && <div className="tutor-sources" aria-label="Lecture sources">{message.sources.map((source, index) => <button type="button" key={`${source.startTextOffset}-${index}`} onClick={() => onOpenSource(source)}><span>↗</span><span>{source.label}{timeLabel(source.startTimeSeconds) ? ` · ${timeLabel(source.startTimeSeconds)}` : ""}</span></button>)}</div>}
    </div>
  </article>;
}

export function LectureTutorPanel({ lectureId, chapters, chaptersStale, initialChapterId = null, initialQuestion = "", onOpenSource }: Props) {
  const initialChapter = chapters.find((chapter) => chapter.id === initialChapterId) || null;
  const [scope, setScope] = useState<LectureTutorScope>(initialChapter && !chaptersStale ? "chapter" : "lecture");
  const [chapterId, setChapterId] = useState<string | null>(initialChapter && !chaptersStale ? initialChapter.id : null);
  const [conversations, setConversations] = useState<LectureConversationSummary[]>([]);
  const [active, setActive] = useState<LectureConversationDetail | null>(null);
  const [index, setIndex] = useState<LectureTutorIndexStatus>({ status: "missing", chunkCount: 0, updatedAt: null });
  const [remaining, setRemaining] = useState<number | null>(null);
  const [limit, setLimit] = useState<number | null>(null);
  const [plan, setPlan] = useState<PlanType>("free");
  const [question, setQuestion] = useState(initialQuestion);
  const [status, setStatus] = useState<"loading" | "idle" | "sending" | "indexing" | "deleting">("loading");
  const [error, setError] = useState("");
  const endRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  const starterQuestions = useMemo(() => {
    const chapter = chapters.find((item) => item.id === chapterId);
    return chapter && scope === "chapter"
      ? [`Summarize ${chapter.title}`, `Explain the hardest idea in ${chapter.title} simply`, `Quiz me on ${chapter.title}`]
      : ["Summarize the main idea of this lecture", "What were the most important concepts?", "Explain the hardest concept simply", "Quiz me on this lecture"];
  }, [chapterId, chapters, scope]);

  useEffect(() => {
    let current = true;
    void loadLectureTutorRequest(lectureId).then(async (data) => {
      if (!current) return;
      setConversations(data.conversations); setIndex(data.index); setRemaining(data.usage.remaining); setLimit(data.usage.limit); setPlan(data.usage.plan);
      const preferred = initialChapterId ? data.conversations.find((item) => item.chapterId === initialChapterId) : data.conversations[0];
      if (preferred) {
        const detail = await loadLectureConversationRequest(lectureId, preferred.id);
        if (current) { setActive(detail); setScope(detail.scope); setChapterId(detail.chapterId); }
      }
    }).catch((caught) => { if (current) setError(caught instanceof Error ? caught.message : "Ask Buddy couldn't load."); }).finally(() => { if (current) setStatus("idle"); });
    return () => { current = false; };
  }, [initialChapterId, lectureId]);

  useEffect(() => { trackProductEvent("ask_buddy_opened", { scopeType: initialChapterId ? "chapter" : "lecture", feature: "ask_buddy" }); }, [initialChapterId]);

  useEffect(() => { endRef.current?.scrollIntoView({ block: "nearest" }); }, [active?.messages.length, status]);

  useEffect(() => {
    if (remaining === 0) trackProductEvent("limit_reached", { plan, eventContext: "tutor_limit" });
    else if (remaining !== null && limit !== null && remaining <= Math.max(1, Math.ceil(limit * 0.2))) trackProductEvent("limit_warning_shown", { plan, eventContext: "tutor_limit" });
  }, [limit, plan, remaining]);

  function beginNew(nextScope = scope, nextChapterId = chapterId) {
    setActive(null); setScope(nextScope); setChapterId(nextScope === "chapter" ? nextChapterId : null); setQuestion(""); setError("");
    window.setTimeout(() => inputRef.current?.focus(), 0);
  }

  async function selectConversation(item: LectureConversationSummary) {
    setStatus("loading"); setError("");
    try { const detail = await loadLectureConversationRequest(lectureId, item.id); setActive(detail); setScope(detail.scope); setChapterId(detail.chapterId); }
    catch (caught) { setError(caught instanceof Error ? caught.message : "This conversation couldn't load."); }
    finally { setStatus("idle"); }
  }

  async function updateIndex() {
    setStatus("indexing"); setError("");
    try { const result = await updateLectureTutorIndexRequest(lectureId); setIndex(result.index); }
    catch (caught) { setError(caught instanceof Error ? caught.message : "Ask Buddy couldn't update."); }
    finally { setStatus("idle"); }
  }

  async function send(text = question) {
    const value = text.trim();
    if (!value || status === "sending") return;
    setStatus("sending"); setError(""); setQuestion("");
    trackProductEvent("ask_buddy_message_sent", { scopeType: scope, feature: "ask_buddy" });
    try {
      const reply = await askLectureTutorRequest(lectureId, { question: value, conversationId: active?.id || null, scope, chapterId: scope === "chapter" ? chapterId : null, requestId: crypto.randomUUID() });
      const next: LectureConversationDetail = active?.id === reply.conversation.id
        ? { ...reply.conversation, messages: [...active.messages, reply.userMessage, reply.assistantMessage] }
        : { ...reply.conversation, messages: [reply.userMessage, reply.assistantMessage] };
      setActive(next); setConversations((items) => [reply.conversation, ...items.filter((item) => item.id !== reply.conversation.id)]); setIndex(reply.index); setRemaining(reply.usage.remaining); setLimit(reply.usage.limit);
    } catch (caught) { if (caught instanceof TranscriptionRequestError && caught.usage) { setRemaining(caught.usage.remaining); setLimit(caught.usage.limit); setPlan(caught.usage.plan); } setQuestion(value); setError(caught instanceof Error ? caught.message : "I couldn't search this lecture right now. Please try again."); }
    finally { setStatus("idle"); window.setTimeout(() => inputRef.current?.focus(), 0); }
  }

  async function removeConversation() {
    if (!active || !window.confirm(`Delete “${active.title}”? This removes its saved tutor messages.`)) return;
    setStatus("deleting"); setError("");
    try { await deleteLectureConversationRequest(lectureId, active.id); setConversations((items) => items.filter((item) => item.id !== active.id)); setActive(null); }
    catch (caught) { setError(caught instanceof Error ? caught.message : "This conversation couldn't be deleted."); }
    finally { setStatus("idle"); }
  }

  const selectedChapter = chapters.find((chapter) => chapter.id === chapterId) || null;
  return <section className="lecture-tutor-card" aria-labelledby="ask-buddy-heading">
    <header className="tutor-heading"><div><span className="step-label">Grounded AI tutor</span><h2 id="ask-buddy-heading">Ask Buddy</h2><p>Answers come from your edited lecture transcript—not from a generic chatbot.</p></div>{remaining !== null && <span className={`tutor-usage ${remaining === 0 ? "reached" : ""}`}>{remaining} of {limit} replies left</span>}</header>
    {remaining === 0 && <div className="tutor-limit-message" role="alert">You’ve used today’s Ask Buddy allowance. Your lecture and previous answers remain available. <Link href={`/pricing?source=tutor_limit&returnTo=${encodeURIComponent(`/lecture/${lectureId}?tab=tutor`)}`} onClick={() => trackProductEvent("upgrade_cta_clicked", { plan, eventContext: "tutor_limit" })}>{plan === "guest" ? "Create a free account" : "View Pro"}</Link></div>}
    {index.status !== "ready" && <div className="tutor-index-notice" role="status"><div><b>{index.status === "stale" ? "Your transcript changed." : "Prepare this lecture for grounded answers."}</b><span>{index.status === "stale" ? "Update Ask Buddy before the next answer so it never uses stale transcript content." : "A private retrieval index is created once and reused for future questions."}</span></div><button type="button" className="secondary-button" disabled={status === "indexing"} onClick={() => void updateIndex()}>{status === "indexing" ? "Preparing…" : index.status === "stale" ? "Update AI Tutor" : "Prepare Ask Buddy"}</button></div>}
    {error && <div className="lecture-error" role="alert"><b>Ask Buddy needs attention</b><p>{error}</p></div>}
    <div className="tutor-workspace">
      <aside className="tutor-conversations" aria-label="Tutor conversations"><div className="tutor-conversation-heading"><b>Conversations</b><button type="button" onClick={() => beginNew()}>+ New Chat</button></div>{conversations.length ? <div className="tutor-conversation-list">{conversations.map((item) => <button type="button" key={item.id} className={active?.id === item.id ? "active" : ""} aria-current={active?.id === item.id ? "true" : undefined} onClick={() => void selectConversation(item)}><b>{item.title}</b><span>{item.scope === "chapter" ? item.chapterTitle || "Chapter" : "Entire Lecture"}</span></button>)}</div> : <p>No saved chats yet.</p>}</aside>
      <div className="tutor-chat">
        <div className="tutor-toolbar"><label><span>Scope</span><select value={scope === "chapter" ? chapterId || "" : "lecture"} onChange={(event) => { const value = event.target.value; beginNew(value === "lecture" ? "lecture" : "chapter", value === "lecture" ? null : value); }}><option value="lecture">Entire Lecture</option>{!chaptersStale && chapters.filter((chapter) => chapter.studyRelevant).map((chapter) => <option key={chapter.id} value={chapter.id}>{chapter.title}</option>)}</select></label>{active && <button type="button" className="text-button danger-text" disabled={status === "deleting"} onClick={() => void removeConversation()}>Delete Chat</button>}</div>
        <div className="tutor-messages" aria-live="polite" aria-busy={status === "sending"}>{status === "loading" && !active ? <p className="tutor-loading">Loading your tutor conversations…</p> : !active?.messages.length ? <div className="tutor-empty"><span aria-hidden="true">B</span><h3>{selectedChapter ? `Ask about ${selectedChapter.title}` : "What would you like to understand?"}</h3><p>Try a grounded explanation, one-question recall session, hint, or teach-back.</p><div className="tutor-starters">{starterQuestions.map((starter) => <button type="button" key={starter} onClick={() => void send(starter)}>{starter}</button>)}</div></div> : active.messages.map((message) => <TutorMessage key={message.id} message={message} onOpenSource={onOpenSource} />)}
          {status === "sending" && <div className="tutor-checking" role="status"><span>B</span><p>Buddy is checking your lecture…</p></div>}<div ref={endRef} />
        </div>
        <form className="tutor-composer" onSubmit={(event) => { event.preventDefault(); void send(); }}><label htmlFor="lecture-tutor-question">Ask something about this lecture</label><div><textarea ref={inputRef} id="lecture-tutor-question" value={question} maxLength={3_000} rows={2} placeholder="Explain, quiz me, give a hint, or check my understanding…" onChange={(event) => setQuestion(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void send(); } }} /><button type="submit" className="primary-button" disabled={!question.trim() || status === "sending" || remaining === 0}>Send</button></div><small>{question.length.toLocaleString()} / 3,000 characters · Enter to send, Shift+Enter for a new line</small></form>
      </div>
    </div>
  </section>;
}
