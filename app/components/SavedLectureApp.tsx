"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { ChatGPTUser } from "../chatgpt-auth";
import type { SavedLectureDetail } from "../services/lecturePersistence";
import { loadLectureRequest, updateLectureRequest } from "../services/lectureClient";
import { PersistenceRequestError } from "../services/studyPersistenceClient";
import { countTranscriptWords, formatRecordingTime } from "../utils/lectureRecording";
import { AppHeader } from "./AppHeader";
import { StudySetActions } from "./StudySetActions";
import { LectureNotesPanel } from "./LectureNotesPanel";
import { LectureStudyPanel } from "./LectureStudyPanel";
import { LectureChaptersPanel } from "./LectureChaptersPanel";
import type { LectureChapter } from "../services/lectureChapterTypes";
import type { LectureTutorSourceRef } from "../services/lectureTutorTypes";
import { LectureTutorPanel } from "./LectureTutorPanel";

type Props = { id: string; user: ChatGPTUser; signInPath: string; signOutPath: string; initialTab?: "transcript" | "tutor"; initialTutorQuestion?: string };

export function SavedLectureApp({ id, user, signInPath, signOutPath, initialTab = "transcript", initialTutorQuestion = "" }: Props) {
  const [lecture, setLecture] = useState<SavedLectureDetail | null>(null);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [status, setStatus] = useState<"idle" | "saving" | "saved">("idle");
  const [tab, setTab] = useState<"chapters" | "transcript" | "notes" | "flashcards" | "quiz" | "tutor">(initialTab);
  const [tutorChapterId, setTutorChapterId] = useState<string | null>(null);
  const transcriptRef = useRef<HTMLTextAreaElement | null>(null);
  const pendingRange = useRef<{ start: number; end: number } | null>(null);

  useEffect(() => {
    let active = true;
    void loadLectureRequest(id).then((saved) => { if (active) { setLecture(saved); setDraft(saved.editedTranscript); } }).catch((caught) => {
      if (caught instanceof PersistenceRequestError && caught.status === 401) { window.location.assign(signInPath); return; }
      if (active) setError(caught instanceof Error ? caught.message : "We couldn't load this lecture.");
    });
    return () => { active = false; };
  }, [id, signInPath]);

  useEffect(() => {
    if (tab !== "transcript" || !pendingRange.current) return;
    const range = pendingRange.current; pendingRange.current = null;
    window.setTimeout(() => { transcriptRef.current?.focus(); transcriptRef.current?.setSelectionRange(range.start, range.end); }, 0);
  }, [tab]);

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (!lecture || draft === lecture.editedTranscript) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [draft, lecture]);

  async function save() {
    if (!lecture || !draft.trim()) return;
    setStatus("saving"); setError("");
    try {
      const saved = await updateLectureRequest(id, { editedTranscript: draft });
      setLecture((current) => current ? { ...current, ...saved, chapterCollection: current.chapterCollection.chapters.length ? { ...current.chapterCollection, stale: true } : current.chapterCollection } : current); setDraft(saved.editedTranscript); setStatus("saved");
    } catch (caught) { setStatus("idle"); setError(caught instanceof Error ? caught.message : "We couldn't save your edits."); }
  }

  function openTranscriptChapter(chapter: LectureChapter) {
    pendingRange.current = { start: chapter.startTextOffset, end: chapter.endTextOffset };
    setTab("transcript");
  }

  function openTranscriptSource(source: Pick<LectureTutorSourceRef, "startTextOffset" | "endTextOffset">) {
    pendingRange.current = { start: source.startTextOffset, end: source.endTextOffset };
    setTab("transcript");
  }

  return (
    <main className="app-shell lecture-shell">
      <AppHeader user={user} signInPath={signInPath} signOutPath={signOutPath} />
      <section className="lecture-page saved-lecture-page">
        <div className="detail-breadcrumbs"><Link href="/dashboard">Dashboard</Link><span>›</span><span>Lecture transcript</span></div>
        {!lecture && !error && <div className="dashboard-loading" role="status" aria-label="Loading lecture"><i /><i /><i /></div>}
        {error && !lecture && <div className="dashboard-error" role="alert"><b>Lecture couldn’t load</b><p>{error}</p><Link className="secondary-button link-button" href="/dashboard">Back to dashboard</Link></div>}
        {lecture && <>
          <header className="saved-lecture-heading">
            <div><span className="step-label">Saved lecture</span><h1>{lecture.title}</h1><p>{formatRecordingTime(lecture.durationSeconds)} · {countTranscriptWords(draft).toLocaleString()} words · updated {new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(new Date(lecture.updatedAt))}</p></div>
            <StudySetActions studySetId={lecture.id} title={lecture.title} signInPath={signInPath} resourceType="lecture" variant="buttons" onRenamed={(title, updatedAt) => setLecture((current) => current ? { ...current, title, updatedAt } : current)} onDeleted={() => window.location.assign("/dashboard?deleted=1")} />
          </header>
          <div className="lecture-study-shortcuts"><button type="button" className="primary-button tutor-shortcut" onClick={() => { setTutorChapterId(null); setTab("tutor"); }}>✦ Ask Buddy</button><a className="secondary-button link-button" href={`/adaptive?scope=lecture&lecture=${encodeURIComponent(lecture.id)}`}>Adaptive Practice</a><a className="secondary-button link-button" href={`/progress?lecture=${encodeURIComponent(lecture.id)}`}>Chapter Progress</a><button type="button" className="secondary-button" onClick={() => setTab("chapters")}>{lecture.chapterCollection.chapters.length ? `Browse Chapters (${lecture.chapterCollection.chapters.length})` : "Create Smart Chapters"}</button><button type="button" className="secondary-button" onClick={() => setTab("flashcards")}>{lecture.studyMaterial.flashcardCount ? `Study Flashcards (${lecture.studyMaterial.flashcardCount})` : "Generate Flashcards"}</button><button type="button" className="secondary-button" onClick={() => setTab("quiz")}>{lecture.studyMaterial.quizQuestionCount ? `Take Quiz (${lecture.studyMaterial.quizQuestionCount})` : "Generate Quiz"}</button></div>
          <div className="lecture-detail-tabs" role="tablist" aria-label="Lecture content"><button type="button" role="tab" aria-selected={tab === "chapters"} className={tab === "chapters" ? "active" : ""} onClick={() => setTab("chapters")}>Chapters {lecture.chapterCollection.chapters.length ? "✓" : ""}</button><button type="button" role="tab" aria-selected={tab === "transcript"} className={tab === "transcript" ? "active" : ""} onClick={() => setTab("transcript")}>Transcript</button><button type="button" role="tab" aria-selected={tab === "notes"} className={tab === "notes" ? "active" : ""} onClick={() => setTab("notes")}>Study Notes {lecture.studyNotes ? "✓" : ""}</button><button type="button" role="tab" aria-selected={tab === "flashcards"} className={tab === "flashcards" ? "active" : ""} onClick={() => setTab("flashcards")}>Flashcards {lecture.studyMaterial.flashcardCount ? "✓" : ""}</button><button type="button" role="tab" aria-selected={tab === "quiz"} className={tab === "quiz" ? "active" : ""} onClick={() => setTab("quiz")}>Quiz {lecture.studyMaterial.quizQuestionCount ? "✓" : ""}</button><button type="button" role="tab" aria-selected={tab === "tutor"} className={tab === "tutor" ? "active" : ""} onClick={() => { setTutorChapterId(null); setTab("tutor"); }}>Ask Buddy</button></div>
          {tab === "chapters" && <LectureChaptersPanel user={user} lectureId={lecture.id} transcript={draft} collection={lecture.chapterCollection} onCollectionChange={(chapterCollection) => setLecture((current) => current ? { ...current, chapterCollection } : current)} onOpenTranscript={openTranscriptChapter} onAskBuddy={(chapter) => { setTutorChapterId(chapter.id); setTab("tutor"); }} />}
          {tab === "transcript" && <section className="transcript-card">
            <div className="transcript-heading"><div><span className="step-label">Transcript</span><h2>Edit transcript</h2></div><span>{countTranscriptWords(draft).toLocaleString()} words</span></div>
            <p className="transcript-note">Edits save to your private account. The original raw audio was never stored.</p>
            <textarea ref={transcriptRef} value={draft} onChange={(event) => { setDraft(event.target.value); setStatus("idle"); }} aria-label="Editable saved lecture transcript" />
            {error && <div className="lecture-error" role="alert"><p>{error}</p></div>}
            <div className="transcript-actions"><button className="primary-button" type="button" disabled={!draft.trim() || status === "saving" || draft === lecture.editedTranscript} onClick={() => void save()}>{status === "saving" ? "Saving…" : status === "saved" ? "✓ Saved" : "Save changes"}</button><Link className="secondary-button link-button" href="/dashboard">Back to dashboard</Link></div>
          </section>}
          {tab === "notes" && <LectureNotesPanel user={user} lectureId={lecture.id} initialNotes={lecture.studyNotes} />}
          {tab === "flashcards" && <LectureStudyPanel user={user} transcript={draft} transcriptNeedsSave={draft !== lecture.editedTranscript} lectureId={lecture.id} initialSummary={lecture.studyMaterial} preferredMode="flashcards" />}
          {tab === "quiz" && <LectureStudyPanel user={user} transcript={draft} transcriptNeedsSave={draft !== lecture.editedTranscript} lectureId={lecture.id} initialSummary={lecture.studyMaterial} preferredMode="quiz" />}
          {tab === "tutor" && <LectureTutorPanel key={`${lecture.id}:${tutorChapterId || "lecture"}`} lectureId={lecture.id} chapters={lecture.chapterCollection.chapters} chaptersStale={lecture.chapterCollection.stale || draft !== lecture.editedTranscript} initialChapterId={tutorChapterId} initialQuestion={initialTutorQuestion} onOpenSource={openTranscriptSource} />}
        </>}
      </section>
    </main>
  );
}
