"use client";

import { useEffect, useMemo, useState } from "react";
import type { ChatGPTUser } from "../chatgpt-auth";
import type { LectureChapter, LectureChapterCollection } from "../services/lectureChapterTypes";
import { generateLectureChaptersRequest, renameLectureChapterRequest } from "../services/lectureClient";
import { LectureStudyPanel } from "./LectureStudyPanel";

type Props = {
  user: ChatGPTUser;
  lectureId: string;
  transcript: string;
  collection: LectureChapterCollection;
  onCollectionChange: (collection: LectureChapterCollection) => void;
  onOpenTranscript: (chapter: LectureChapter) => void;
  onAskBuddy?: (chapter: LectureChapter) => void;
};

function timeLabel(seconds: number | null) {
  if (seconds === null) return null;
  const minutes = Math.floor(seconds / 60);
  return `${String(minutes).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

export function LectureChaptersPanel({ user, lectureId, transcript, collection, onCollectionChange, onOpenTranscript, onAskBuddy }: Props) {
  const [selectedId, setSelectedId] = useState(collection.chapters[0]?.id || "");
  const [generating, setGenerating] = useState(false);
  const [progress, setProgress] = useState("Reading topic transitions…");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [renaming, setRenaming] = useState("");
  const [renameTitle, setRenameTitle] = useState("");
  const [studyOpen, setStudyOpen] = useState(false);

  useEffect(() => {
    if (!generating) return;
    const messages = ["Reading topic transitions…", "Mapping chapter boundaries…", "Combining chapter summaries…"];
    let index = 0;
    const timer = window.setInterval(() => { index = Math.min(index + 1, messages.length - 1); setProgress(messages[index]); }, 2_500);
    return () => window.clearInterval(timer);
  }, [generating]);

  const selected = useMemo(() => collection.chapters.find((chapter) => chapter.id === selectedId) || collection.chapters[0] || null, [collection.chapters, selectedId]);

  async function generate() {
    const replaceConfirmed = collection.hasStudyMaterial
      ? window.confirm("Updating chapters will replace current chapter boundaries and remove study material linked to those chapters. Continue?")
      : collection.chapters.length
        ? window.confirm("Create an updated chapter map? Current chapters stay available unless the new set succeeds.")
        : true;
    if (!replaceConfirmed) return;
    setGenerating(true); setError(""); setMessage(""); setProgress("Reading topic transitions…"); setStudyOpen(false);
    try {
      const next = await generateLectureChaptersRequest(lectureId, { generationRequestId: crypto.randomUUID(), replaceConfirmed });
      onCollectionChange(next); setSelectedId(next.chapters[0]?.id || ""); setMessage(`${next.chapters.length} smart chapter${next.chapters.length === 1 ? "" : "s"} ready.`);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "We couldn't create chapters. Existing chapters are unchanged."); }
    finally { setGenerating(false); }
  }

  async function rename(chapter: LectureChapter) {
    const title = renameTitle.trim();
    if (!title || title === chapter.title) { setRenaming(""); return; }
    setError("");
    try {
      await renameLectureChapterRequest(lectureId, chapter.id, title);
      onCollectionChange({ ...collection, chapters: collection.chapters.map((item) => item.id === chapter.id ? { ...item, title } : item) });
      setRenaming(""); setMessage("Chapter title updated.");
    } catch (caught) { setError(caught instanceof Error ? caught.message : "We couldn't rename this chapter."); }
  }

  if (generating) return <section className="lecture-chapters-card chapter-generation-progress" aria-live="polite"><div className="loader-orbit"><span>✦</span></div><span className="step-label">Smart chapters</span><h2>{progress}</h2><p>Your transcript stays available while Buddy AI detects semantic topic boundaries.</p></section>;

  return <section className="lecture-chapters-card" aria-labelledby="lecture-chapters-heading">
    <div className="lecture-chapters-heading"><div><span className="step-label">Topic navigation</span><h2 id="lecture-chapters-heading">Lecture Chapters</h2><p>Jump to a topic or generate study material from only that chapter.</p></div><button type="button" className={collection.chapters.length ? "secondary-button" : "primary-button"} onClick={() => void generate()}>{collection.chapters.length ? "Update Chapters" : "Create Smart Chapters"}</button></div>
    {collection.stale && <div className="chapter-stale-warning" role="alert"><b>Your transcript changed after these chapters were created.</b><span>Update chapters before using chapter-specific study actions.</span></div>}
    {error && <div className="lecture-error" role="alert"><b>Chapters need attention</b><p>{error}</p></div>}
    {message && <div className="lecture-notice" role="status">✓ {message}</div>}
    {!collection.chapters.length ? <div className="chapters-empty"><span aria-hidden="true">⌁</span><h3>Turn this transcript into a topic map</h3><p>Older lectures work too. Timestamps appear only when reliable recording segment timing is available.</p></div> : <div className="chapter-workspace">
      <nav className="chapter-list" aria-label="Lecture chapters">{collection.chapters.map((chapter) => <button type="button" key={chapter.id} className={selected?.id === chapter.id ? "active" : ""} aria-current={selected?.id === chapter.id ? "true" : undefined} onClick={() => { setSelectedId(chapter.id); setStudyOpen(false); }}><span>{String(chapter.position + 1).padStart(2, "0")}</span><b>{chapter.title}</b>{timeLabel(chapter.startTimeSeconds) && <time aria-label={`Starts at ${timeLabel(chapter.startTimeSeconds)}`}>{timeLabel(chapter.startTimeSeconds)}</time>}</button>)}</nav>
      {selected && <article className="chapter-detail" aria-labelledby={`chapter-${selected.id}`}>
        <div className="chapter-detail-heading"><div><span className="step-label">Chapter {String(selected.position + 1).padStart(2, "0")}</span>{renaming === selected.id ? <div className="chapter-rename"><label><span className="visually-hidden">Chapter title</span><input value={renameTitle} maxLength={100} onChange={(event) => setRenameTitle(event.target.value)} /></label><button type="button" className="primary-button" onClick={() => void rename(selected)}>Save title</button><button type="button" className="text-button" onClick={() => setRenaming("")}>Cancel</button></div> : <h3 id={`chapter-${selected.id}`}>{selected.title}</h3>}</div>{renaming !== selected.id && <button type="button" className="text-button" onClick={() => { setRenaming(selected.id); setRenameTitle(selected.title); }}>Rename</button>}</div>
        <p>{selected.summary}</p>
        {selected.keyConcepts.length > 0 && <div className="chapter-concepts" aria-label="Key concepts">{selected.keyConcepts.map((concept) => <span key={concept}>{concept}</span>)}</div>}
        {!selected.studyRelevant && <p className="chapter-admin-note">This section appears administrative or off-topic, so study generation is disabled.</p>}
        <div className="chapter-detail-actions"><button type="button" className="secondary-button" onClick={() => onOpenTranscript(selected)}>Open transcript section</button>{selected.studyRelevant && !collection.stale && onAskBuddy && <button type="button" className="secondary-button" onClick={() => onAskBuddy(selected)}>Ask Buddy</button>}{selected.studyRelevant && !collection.stale && <a className="secondary-button link-button" href={`/adaptive?scope=chapter&lecture=${encodeURIComponent(lectureId)}&chapter=${encodeURIComponent(selected.id)}`}>Adaptive Practice</a>}{selected.studyRelevant && !collection.stale && <button type="button" className="primary-button" onClick={() => setStudyOpen((current) => !current)}>{studyOpen ? "Close Chapter Study" : "Study This Chapter"}</button>}</div>
      </article>}
    </div>}
    {selected && studyOpen && !collection.stale && <LectureStudyPanel user={user} lectureId={lectureId} chapterId={selected.id} chapterTitle={selected.title} transcript={transcript.slice(selected.startTextOffset, selected.endTextOffset)} initialSummary={selected.studyMaterial} onSavedStudySet={(studySet) => onCollectionChange({ ...collection, hasStudyMaterial: true, chapters: collection.chapters.map((chapter) => chapter.id === selected.id ? { ...chapter, studyMaterial: { studySetId: studySet.studySet.id, flashcardCount: studySet.flashcards.length, quizQuestionCount: studySet.quiz.length, hasReviewHistory: studySet.review.totalReviewed > 0, quizAttemptCount: studySet.quizAttemptCount, focus: selected.studyMaterial.focus } } : chapter) })} />}
  </section>;
}
