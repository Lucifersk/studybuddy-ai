"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ChatGPTUser } from "../chatgpt-auth";
import type { LectureRecordingState } from "../types";
import type { TranscriptionUsageSummary } from "../services/usageTypes";
import type { LectureNotesDocument } from "../services/lectureNotesTypes";
import type { LectureTranscriptSegmentInput } from "../services/lectureChapterTypes";
import { EMPTY_CHAPTER_COLLECTION } from "../services/lectureChapterTypes";
import {
  TranscriptionRequestError,
  finishTranscription,
  loadTranscriptionUsage,
  saveLectureRequest,
  transcribeAudioSegment,
  updateLectureRequest,
} from "../services/lectureClient";
import { PersistenceRequestError } from "../services/studyPersistenceClient";
import {
  LECTURE_SEGMENT_SECONDS,
  LECTURE_WARNING_SECONDS,
  MAX_LECTURE_SECONDS,
  MAX_TRANSCRIPTION_SEGMENT_BYTES,
  countTranscriptWords,
  formatRecordingTime,
  negotiateRecordingMimeType,
} from "../utils/lectureRecording";
import { AppHeader } from "./AppHeader";
import { LectureNotesPanel } from "./LectureNotesPanel";
import { LectureStudyPanel, type LectureStudyDraft } from "./LectureStudyPanel";
import { LectureChaptersPanel } from "./LectureChaptersPanel";
import { trackProductEvent } from "../utils/productAnalytics";

type Props = { user: ChatGPTUser | null; signInPath: string; signOutPath: string };
type StopReason = "rotate" | "finish" | "cancel";
type NotesDraft = { notes: LectureNotesDocument; settings: { depth: "concise" | "standard" | "detailed"; subject: string; examType: string; includeBuddyExamples: boolean }; provider: string; model: string | null };
type Draft = { version: 1 | 2 | 3 | 4; title: string; rawTranscript: string; editedTranscript: string; durationSeconds: number; transcriptSegments?: LectureTranscriptSegmentInput[]; studyNotes?: NotesDraft | null; studyMaterial?: LectureStudyDraft | null };

const DRAFT_KEY = "buddy-ai:lecture-auth-draft";

function analyticsDuration(seconds: number) { return seconds < 300 ? "under_5m" as const : seconds < 900 ? "5_15m" as const : seconds < 1_800 ? "15_30m" as const : seconds < 3_600 ? "30_60m" as const : "60m_plus" as const; }

function defaultTitle() {
  return `Lecture — ${new Intl.DateTimeFormat("en", { month: "short", day: "numeric" }).format(new Date())}`;
}

function parseDraft(raw: string): Draft | null {
  try {
    const draft = JSON.parse(raw) as Partial<Draft>;
    if ((draft.version !== 1 && draft.version !== 2 && draft.version !== 3 && draft.version !== 4) || typeof draft.title !== "string" || typeof draft.rawTranscript !== "string" || typeof draft.editedTranscript !== "string" || !Number.isInteger(draft.durationSeconds)) return null;
    return draft as Draft;
  } catch { return null; }
}

export function LectureRecorderApp({ user, signInPath, signOutPath }: Props) {
  const [state, setState] = useState<LectureRecordingState>("idle");
  const [title, setTitle] = useState(defaultTitle);
  const [elapsed, setElapsed] = useState(0);
  const [rawTranscript, setRawTranscript] = useState("");
  const [transcript, setTranscript] = useState("");
  const [transcriptSegments, setTranscriptSegments] = useState<LectureTranscriptSegmentInput[]>([]);
  const [chapterCollection, setChapterCollection] = useState(EMPTY_CHAPTER_COLLECTION);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [confirmStop, setConfirmStop] = useState(false);
  const [progress, setProgress] = useState({ current: 0, total: 0 });
  const [usage, setUsage] = useState<TranscriptionUsageSummary | null>(null);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [supported, setSupported] = useState<boolean | null>(null);
  const [hasRetainedAudio, setHasRetainedAudio] = useState(false);
  const [savedLectureId, setSavedLectureId] = useState("");
  const [notesDraft, setNotesDraft] = useState<NotesDraft | null>(null);
  const [studyDraft, setStudyDraft] = useState<LectureStudyDraft | null>(null);
  const planRecordingSeconds = usage?.maxDurationSeconds ?? MAX_LECTURE_SECONDS;
  const maxRecordingSeconds = usage ? Math.min(planRecordingSeconds, usage.monthlyRemainingSeconds) : planRecordingSeconds;

  const stateRef = useRef(state);
  const elapsedRef = useRef(0);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const segmentsRef = useRef<Blob[]>([]);
  const durationsRef = useRef<number[]>([]);
  const segmentElapsedRef = useRef(0);
  const mimeRef = useRef("");
  const stopReasonRef = useRef<StopReason>("finish");
  const requestIdRef = useRef("");
  const saveKeyRef = useRef("");
  const completedTextsRef = useRef<string[]>([]);
  const retryIndexRef = useRef(0);
  const finishRecordingRef = useRef<() => void>(() => undefined);
  const beginRecorderRef = useRef<(stream: MediaStream, preferredMime: string) => void>(() => undefined);
  const hasUnsavedWorkRef = useRef(false);
  const stopDialogRef = useRef<HTMLDialogElement | null>(null);
  const keepRecordingRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => { stateRef.current = state; }, [state]);
  useEffect(() => { hasUnsavedWorkRef.current = state === "complete" && Boolean(transcript.trim()) && saveState !== "saved"; }, [saveState, state, transcript]);

  useEffect(() => {
    const dialog = stopDialogRef.current;
    if (confirmStop && dialog && !dialog.open) {
      dialog.showModal();
      window.setTimeout(() => keepRecordingRef.current?.focus(), 0);
    }
    if (!confirmStop && dialog?.open) dialog.close();
  }, [confirmStop]);

  useEffect(() => {
    const supportTimer = window.setTimeout(() => {
      setSupported(Boolean("mediaDevices" in navigator && typeof MediaRecorder !== "undefined"));
      const stored = window.sessionStorage.getItem(DRAFT_KEY);
      if (stored) {
        window.sessionStorage.removeItem(DRAFT_KEY);
        const draft = parseDraft(stored);
        if (draft) {
          setTitle(draft.title); setRawTranscript(draft.rawTranscript); setTranscript(draft.editedTranscript); setTranscriptSegments(draft.transcriptSegments || []); setElapsed(draft.durationSeconds); elapsedRef.current = draft.durationSeconds; setNotesDraft(draft.studyNotes || null); setStudyDraft(draft.studyMaterial || null); setState("complete");
        }
      }
    }, 0);
    void loadTranscriptionUsage().then(setUsage).catch(() => undefined);
    return () => window.clearTimeout(supportTimer);
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (stateRef.current !== "recording") return;
      setElapsed((current) => {
        const next = Math.min(current + 1, maxRecordingSeconds);
        elapsedRef.current = next;
        if (next >= maxRecordingSeconds) window.setTimeout(() => finishRecordingRef.current(), 0);
        return next;
      });
      segmentElapsedRef.current += 1;
      if (segmentElapsedRef.current >= LECTURE_SEGMENT_SECONDS && recorderRef.current?.state === "recording") {
        stopReasonRef.current = "rotate";
        recorderRef.current.stop();
      }
    }, 1_000);
    return () => window.clearInterval(timer);
  }, [maxRecordingSeconds]);

  useEffect(() => {
    if (!usage) return;
    if (usage.limitReached) trackProductEvent("limit_reached", { plan: usage.plan, eventContext: "transcription_limit" });
    else if (usage.nearLimit) trackProductEvent("limit_warning_shown", { plan: usage.plan, eventContext: "transcription_limit" });
  }, [usage]);

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (!(["requesting", "recording", "paused", "processing", "transcribing"] as LectureRecordingState[]).includes(stateRef.current) && !hasUnsavedWorkRef.current) return;
      event.preventDefault(); event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  useEffect(() => () => {
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") { stopReasonRef.current = "cancel"; recorder.stop(); }
    streamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  const stopTracks = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }, []);

  const transcribe = useCallback(async (segments: Blob[], durations: number[], startIndex: number) => {
    setState("transcribing"); setError(""); setNotice(""); setProgress({ current: startIndex, total: segments.length });
    const totalDurationSeconds = Math.max(1, elapsedRef.current);
    try {
      for (let index = startIndex; index < segments.length; index += 1) {
        const segment = segments[index];
        if (segment.size > MAX_TRANSCRIPTION_SEGMENT_BYTES) throw new TranscriptionRequestError("A recording segment became too large. Use a different browser audio format and retry.", 413, "transcription_audio_too_large");
        const result = await transcribeAudioSegment(segment, {
          transcriptionRequestId: requestIdRef.current,
          segmentCount: segments.length,
          segmentIndex: index,
          durationSeconds: Math.max(1, durations[index] || 1),
          totalDurationSeconds,
        });
        completedTextsRef.current[index] = result.text;
        retryIndexRef.current = index + 1;
        setProgress({ current: index + 1, total: segments.length });
      }
      const lifecycle = await finishTranscription(requestIdRef.current, "complete");
      setUsage(lifecycle.usage);
      const combined = completedTextsRef.current.join("\n\n").trim();
      setRawTranscript(combined); setTranscript(combined); setTranscriptSegments(completedTextsRef.current.map((text, index) => ({ text, durationSeconds: Math.max(1, durations[index] || 1) }))); setState("complete");
      trackProductEvent("first_generation_completed", { sourceType: "lecture", studyMode: "transcription" });
      trackProductEvent("first_value_reached", { sourceType: "lecture", studyMode: "transcription" });
      segmentsRef.current = []; durationsRef.current = []; chunksRef.current = []; retryIndexRef.current = 0; setHasRetainedAudio(false);
      setNotice("Transcript ready. You can edit it before saving.");
    } catch (caught) {
      if (caught instanceof TranscriptionRequestError && caught.usage && "monthlyUsedSeconds" in caught.usage) setUsage(caught.usage as TranscriptionUsageSummary);
      setError(caught instanceof Error ? caught.message : "We couldn't transcribe this lecture. Your audio remains in this tab for retry.");
      setState("error");
    }
  }, []);

  const beginRecorder = useCallback((stream: MediaStream, preferredMime: string) => {
    chunksRef.current = [];
    const recorder = preferredMime ? new MediaRecorder(stream, { mimeType: preferredMime }) : new MediaRecorder(stream);
    recorderRef.current = recorder;
    mimeRef.current = recorder.mimeType || preferredMime || "audio/webm";
    recorder.ondataavailable = (event) => { if (event.data.size) chunksRef.current.push(event.data); };
    recorder.onerror = () => { setError("The browser stopped recording unexpectedly. Your completed audio segments are still available."); setState("error"); stopTracks(); };
    recorder.onstop = () => {
      const reason = stopReasonRef.current;
      const blob = new Blob(chunksRef.current, { type: mimeRef.current });
      if (blob.size && reason !== "cancel") {
        segmentsRef.current.push(blob);
        durationsRef.current.push(Math.max(1, segmentElapsedRef.current));
        setHasRetainedAudio(true);
      }
      chunksRef.current = [];
      segmentElapsedRef.current = 0;
      if (reason === "rotate" && stateRef.current === "recording" && stream.active) {
        stopReasonRef.current = "finish";
        beginRecorderRef.current(stream, preferredMime);
        return;
      }
      if (reason === "finish") {
        stopTracks();
        void transcribe([...segmentsRef.current], [...durationsRef.current], retryIndexRef.current);
      }
    };
    recorder.start(1_000);
  }, [stopTracks, transcribe]);

  useEffect(() => { beginRecorderRef.current = beginRecorder; }, [beginRecorder]);

  async function startRecording() {
    if (!supported || usage?.limitReached) return;
    trackProductEvent("source_selected", { sourceType: "lecture" });
    setState("requesting"); setError(""); setNotice(""); setElapsed(0); elapsedRef.current = 0; setTranscript(""); setRawTranscript(""); setTranscriptSegments([]);
    segmentsRef.current = []; durationsRef.current = []; completedTextsRef.current = []; retryIndexRef.current = 0; setHasRetainedAudio(false);
    requestIdRef.current = crypto.randomUUID(); saveKeyRef.current = crypto.randomUUID();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: false });
      streamRef.current = stream;
      stream.getAudioTracks().forEach((track) => { track.onended = () => { if (["recording", "paused"].includes(stateRef.current)) { setError("Microphone access ended. Stop and transcribe the audio captured so far."); setState("error"); } }; });
      const mime = negotiateRecordingMimeType((type) => MediaRecorder.isTypeSupported(type));
      stopReasonRef.current = "finish";
      beginRecorder(stream, mime);
      setState("recording");
      trackProductEvent("lecture_recording_started", { sourceType: "lecture" });
      trackProductEvent("first_source_added", { sourceType: "lecture" });
      trackProductEvent("first_study_session_started", { sourceType: "lecture", studyMode: "transcription" });
    } catch (caught) {
      stopTracks();
      const denied = caught instanceof DOMException && (caught.name === "NotAllowedError" || caught.name === "SecurityError");
      setError(denied ? "Microphone permission was blocked. Allow microphone access in your browser settings, then try again." : "Buddy AI couldn't access a microphone. Check that one is connected and not in use elsewhere.");
      setState("error");
    }
  }

  function pauseRecording() {
    if (recorderRef.current?.state !== "recording") return;
    recorderRef.current.pause(); setState("paused");
  }

  function resumeRecording() {
    if (recorderRef.current?.state !== "paused") return;
    recorderRef.current.resume(); setState("recording");
  }

  function finishRecording() {
    const recorder = recorderRef.current;
    if (!recorder || recorder.state === "inactive") return;
    setConfirmStop(false); setState("processing"); stopReasonRef.current = "finish"; recorder.stop();
    trackProductEvent("lecture_recording_completed", { sourceType: "lecture", durationBucket: analyticsDuration(elapsedRef.current), success: true });
  }
  useEffect(() => { finishRecordingRef.current = finishRecording; });

  async function cancelRecording() {
    if (!window.confirm("Cancel this recording and discard its unsent audio?")) return;
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") { stopReasonRef.current = "cancel"; recorder.stop(); }
    stopTracks();
    if (requestIdRef.current) { try { await finishTranscription(requestIdRef.current, "cancel"); } catch { /* No reservation may exist yet. */ } }
    segmentsRef.current = []; durationsRef.current = []; chunksRef.current = []; completedTextsRef.current = []; setHasRetainedAudio(false);
    setElapsed(0); elapsedRef.current = 0; setError(""); setNotice(""); setState("idle");
  }

  function retryTranscription() {
    if (!segmentsRef.current.length) { setState("idle"); setError(""); return; }
    void transcribe([...segmentsRef.current], [...durationsRef.current], retryIndexRef.current);
  }

  function preserveDraft() {
    const draft: Draft = { version: 4, title, rawTranscript, editedTranscript: transcript, durationSeconds: elapsed, transcriptSegments, studyNotes: notesDraft, studyMaterial: studyDraft };
    try { window.sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft)); } catch { /* Sign-in can continue, but tab storage may be unavailable. */ }
  }

  async function saveLecture() {
    if (!user) { preserveDraft(); window.location.assign(signInPath); return; }
    setSaveState("saving"); setError("");
    try {
      const result = savedLectureId
        ? { lecture: await updateLectureRequest(savedLectureId, { title: title.trim(), editedTranscript: transcript }) }
        : await saveLectureRequest({ clientSaveKey: saveKeyRef.current || crypto.randomUUID(), title: title.trim(), rawTranscript, editedTranscript: transcript, durationSeconds: elapsed, transcriptSegments });
      if (!savedLectureId) saveKeyRef.current ||= result.lecture.id;
      setSavedLectureId(result.lecture.id);
      setSaveState("saved"); setNotice("Lecture transcript saved to your dashboard.");
    } catch (caught) {
      if (caught instanceof PersistenceRequestError && caught.status === 401) { preserveDraft(); window.location.assign(signInPath); return; }
      setSaveState("error"); setError(caught instanceof Error ? caught.message : "We couldn't save this lecture.");
    }
  }

  function startOver() {
    if ((transcript || elapsed) && !window.confirm("Start over and discard this unsaved lecture transcript?")) return;
    setState("idle"); setElapsed(0); elapsedRef.current = 0; setTranscript(""); setRawTranscript(""); setTranscriptSegments([]); setChapterCollection(EMPTY_CHAPTER_COLLECTION); setError(""); setNotice(""); setProgress({ current: 0, total: 0 }); setSaveState("idle"); setTitle(defaultTitle()); setHasRetainedAudio(false);
    requestIdRef.current = ""; saveKeyRef.current = ""; completedTextsRef.current = []; setSavedLectureId(""); setNotesDraft(null); setStudyDraft(null);
  }

  const active = state === "recording" || state === "paused";
  const wordCount = useMemo(() => countTranscriptWords(transcript), [transcript]);

  return (
    <main className="app-shell lecture-shell">
      <AppHeader user={user} signInPath={signInPath} signOutPath={signOutPath} />
      <section className="lecture-page">
        <header className="lecture-heading">
          <span className="step-label">Lecture capture</span>
          <h1>Record a lecture. Keep the words.</h1>
          <p>Buddy AI records in this tab, sends temporary audio securely to an external AI transcription provider, and never saves the raw recording.</p>
        </header>

        <section className="lecture-card" aria-labelledby="recorder-heading">
          <div className="lecture-card-heading"><div><h2 id="recorder-heading">Lecture recorder</h2><p>Up to {Math.round(planRecordingSeconds / 60)} minutes per lecture · English and mixed-language speech supported</p></div>{usage && <span className={usage.limitReached ? "lecture-usage reached" : "lecture-usage"}>{Math.floor(usage.monthlyRemainingSeconds / 60)} of {Math.round(usage.monthlyLimitSeconds / 60)} min left this month</span>}</div>
          <label className="lecture-title"><span>Lecture title</span><input value={title} maxLength={100} disabled={active || state === "requesting" || state === "processing" || state === "transcribing"} onChange={(event) => setTitle(event.target.value)} /></label>

          {supported === false ? <div className="lecture-error" role="alert"><b>Recording isn’t supported in this browser.</b><p>Use a current version of Chrome, Edge, Firefox, or Safari on a secure connection.</p></div> : (
            <div className={`recorder-stage ${state}`}>
              <div className="recording-orb" aria-hidden="true"><span /></div>
              <strong className="recording-time">{formatRecordingTime(elapsed)}</strong>
              <p className="recording-state" aria-live="polite">
                {state === "idle" && "Ready to request microphone access"}
                {state === "requesting" && "Waiting for microphone permission…"}
                {state === "recording" && "Recording in progress"}
                {state === "paused" && "Recording paused"}
                {state === "processing" && "Preparing secure audio segments…"}
                {state === "transcribing" && `Transcribing segment ${Math.min(progress.current + 1, progress.total)} of ${progress.total}…`}
                {state === "error" && "Recording needs attention"}
                {state === "complete" && "Transcript complete"}
              </p>
              {elapsed >= Math.min(LECTURE_WARNING_SECONDS, Math.max(60, maxRecordingSeconds - 300)) && active && <p className="duration-warning" role="status">This recording will stop automatically at {Math.round(maxRecordingSeconds / 60)} minutes.</p>}
              <div className="recorder-actions">
                {(state === "idle" || (state === "error" && !hasRetainedAudio)) && <button className="primary-button record-button" type="button" disabled={!supported || usage?.limitReached || !title.trim()} onClick={() => void startRecording()}><span aria-hidden="true">●</span> Start recording</button>}
                {state === "recording" && <><button className="secondary-button" type="button" onClick={pauseRecording}>Ⅱ Pause</button><button className="danger-button" type="button" onClick={() => setConfirmStop(true)}>■ Stop</button></>}
                {state === "paused" && <><button className="primary-button" type="button" onClick={resumeRecording}>▶ Resume</button><button className="danger-button" type="button" onClick={() => setConfirmStop(true)}>■ Stop</button></>}
                {active && <button className="text-button" type="button" onClick={() => void cancelRecording()}>Cancel recording</button>}
                {state === "error" && hasRetainedAudio && <><button className="primary-button" type="button" onClick={retryTranscription}>Retry transcription</button><button className="text-button" type="button" onClick={() => void cancelRecording()}>Discard audio</button></>}
              </div>
              {state === "idle" && <small className="permission-note">Your browser will ask for microphone permission. Audio exists only temporarily in this tab until transcription finishes.</small>}
              {usage?.limitReached && <p className="duration-warning" role="alert">{usage.monthlyRemainingSeconds === 0 ? `Monthly transcription allowance reached. It resets ${new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(usage.monthlyResetAt))}.` : "Daily transcription limit reached. It resets at 00:00 UTC."} Your saved lectures remain available. <Link href="/pricing?source=transcription_limit&returnTo=%2Flecture%2Fnew" onClick={() => trackProductEvent("upgrade_cta_clicked", { plan: usage.plan, eventContext: "transcription_limit" })}>{usage.plan === "guest" ? "Create a free account" : "View Pro"}</Link></p>}
            </div>
          )}
          {state === "transcribing" && <div className="transcription-progress" aria-label="Transcription progress"><span style={{ width: `${progress.total ? progress.current / progress.total * 100 : 0}%` }} /></div>}
          {error && <div className="lecture-error" role="alert"><b>Something went wrong</b><p>{error}</p>{/microphone permission|access a microphone/i.test(error) && <p className="lecture-alternatives">No microphone? <Link href="/start?start=pdf">Upload a PDF</Link> or <Link href="/start?start=notes">paste notes</Link> instead.</p>}</div>}
          {notice && <div className="lecture-notice" role="status">✓ {notice}</div>}
        </section>

        {state === "complete" && (<>
          <section className="recommended-next-card" aria-labelledby="recommended-next-heading"><span aria-hidden="true">✦</span><div><small>Recommended next step</small><h2 id="recommended-next-heading">Turn the transcript into AI study notes</h2><p>Review the transcript first, then create a structured learning guide.</p></div><a className="primary-button link-button" href="#lecture-ai-notes">Create AI Notes ↓</a></section>
          <section className="transcript-card" aria-labelledby="transcript-heading">
            <div className="transcript-heading"><div><span className="step-label">Transcript</span><h2 id="transcript-heading">Edit your lecture transcript</h2></div><span>{wordCount.toLocaleString()} words · {formatRecordingTime(elapsed)}</span></div>
            <p className="transcript-note">There is no 2,000-word limit here. Fix names or punctuation, then save when you’re ready.</p>
            <textarea value={transcript} onChange={(event) => { setTranscript(event.target.value); setSaveState("idle"); if (chapterCollection.chapters.length) setChapterCollection((current) => ({ ...current, stale: true })); }} aria-label="Editable lecture transcript" />
            <div className="transcript-actions">
              <button className="primary-button" type="button" disabled={!transcript.trim() || !title.trim() || saveState === "saving" || saveState === "saved"} onClick={() => void saveLecture()}>{saveState === "saving" ? "Saving…" : saveState === "saved" ? "✓ Saved" : user ? "Save lecture" : "Sign in to save"}</button>
              <button className="secondary-button" type="button" onClick={startOver}>Start over</button>
              {saveState === "saved" && <Link className="text-button link-button" href="/dashboard">Open dashboard →</Link>}
            </div>
            {!user && <p className="guest-transcript-note">Guest transcripts stay only in this tab. Sign in to save this lecture to your private dashboard.</p>}
          </section>
          {user && savedLectureId && <LectureChaptersPanel user={user} lectureId={savedLectureId} transcript={transcript} collection={chapterCollection} onCollectionChange={setChapterCollection} onOpenTranscript={(chapter) => { const field = document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Editable lecture transcript"]'); field?.focus(); field?.setSelectionRange(chapter.startTextOffset, chapter.endTextOffset); }} />}
          <LectureNotesPanel user={user} transcript={transcript} lectureId={savedLectureId || undefined} restored={notesDraft} onNotesChange={setNotesDraft} onSignInToSave={() => { preserveDraft(); window.location.assign(signInPath); }} />
          <LectureStudyPanel user={user} transcript={transcript} lectureId={savedLectureId || undefined} transcriptNeedsSave={Boolean(savedLectureId && saveState !== "saved")} restored={studyDraft} onDraftChange={setStudyDraft} onSignInToSave={() => { preserveDraft(); window.location.assign(signInPath); }} />
        </>)}
      </section>

      <dialog ref={stopDialogRef} className="confirmation-panel confirmation-dialog" aria-labelledby="stop-title" onCancel={(event) => { event.preventDefault(); setConfirmStop(false); }} onClose={() => setConfirmStop(false)}><span className="dialog-icon delete" aria-hidden="true">■</span><h2 id="stop-title">Stop recording?</h2><p>Buddy AI will stop the microphone and begin transcribing everything recorded so far.</p><div className="dialog-actions"><button ref={keepRecordingRef} className="secondary-button" type="button" onClick={() => setConfirmStop(false)}>Keep recording</button><button className="primary-button" type="button" onClick={finishRecording}>Stop and transcribe</button></div></dialog>
    </main>
  );
}
