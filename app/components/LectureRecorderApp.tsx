"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ChatGPTUser } from "../chatgpt-auth";
import type { LectureRecordingState } from "../types";
import type { TranscriptionUsageSummary } from "../services/usageTypes";
import type { LectureNotesDocument } from "../services/lectureNotesTypes";
import type { LectureTranscriptSegmentInput } from "../services/lectureChapterTypes";
import { deleteLectureAudioDraft, loadLectureAudioDraft, saveLectureAudioDraft, type LectureAudioDraft, type LectureAudioDraftBase } from "../services/lectureAudioDraft";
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
  appendTranscriptText,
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
  const titleRef = useRef(title);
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
  const [transcriptionAvailable, setTranscriptionAvailable] = useState<boolean | null>(null);
  const [hasRetainedAudio, setHasRetainedAudio] = useState(false);
  const [recoveredAudio, setRecoveredAudio] = useState<LectureAudioDraft | null>(null);
  const [recoveryChecked, setRecoveryChecked] = useState(false);
  const [savedLectureId, setSavedLectureId] = useState("");
  const [notesDraft, setNotesDraft] = useState<NotesDraft | null>(null);
  const [studyDraft, setStudyDraft] = useState<LectureStudyDraft | null>(null);
  const planRecordingSeconds = usage?.maxDurationSeconds ?? MAX_LECTURE_SECONDS;
  const maxRecordingSeconds = usage ? Math.min(planRecordingSeconds, usage.monthlyRemainingSeconds) : planRecordingSeconds;
  const [recordingLimitSeconds, setRecordingLimitSeconds] = useState(maxRecordingSeconds);

  const stateRef = useRef(state);
  const elapsedRef = useRef(0);
  const recordingLimitRef = useRef(maxRecordingSeconds);
  const appendBaseRef = useRef<LectureAudioDraftBase | null>(null);
  const appendWasSavedRef = useRef(false);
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
  const checkpointWriteRef = useRef<Promise<void>>(Promise.resolve());

  const checkpointAudio = useCallback(async (segments = segmentsRef.current, durations = durationsRef.current, updatedSegmentIndex?: number) => {
    if (!requestIdRef.current || !segments.length) return;
    const checkpoint = { title: titleRef.current, requestId: requestIdRef.current, saveKey: saveKeyRef.current, durationSeconds: Math.max(1, elapsedRef.current), segments: [...segments], durations: [...durations], completedTexts: [...completedTextsRef.current], retryIndex: retryIndexRef.current, base: appendBaseRef.current || undefined };
    try {
      const write = checkpointWriteRef.current.then(() => saveLectureAudioDraft(checkpoint, updatedSegmentIndex));
      checkpointWriteRef.current = write.catch(() => undefined);
      await write;
      setRecoveredAudio(null);
    } catch {
      setNotice("This browser could not save an audio recovery checkpoint. Keep this tab open until the transcript is ready.");
    }
  }, []);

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
    void loadLectureAudioDraft().then((draft) => { if (draft) setRecoveredAudio(draft); }).catch(() => undefined).finally(() => setRecoveryChecked(true));
    const supportTimer = window.setTimeout(() => {
      setSupported(Boolean("mediaDevices" in navigator && typeof MediaRecorder !== "undefined"));
      const stored = window.sessionStorage.getItem(DRAFT_KEY);
      if (stored) {
        window.sessionStorage.removeItem(DRAFT_KEY);
        const draft = parseDraft(stored);
        if (draft) {
          titleRef.current = draft.title; setTitle(draft.title); setRawTranscript(draft.rawTranscript); setTranscript(draft.editedTranscript); setTranscriptSegments(draft.transcriptSegments || []); setElapsed(draft.durationSeconds); elapsedRef.current = draft.durationSeconds; setNotesDraft(draft.studyNotes || null); setStudyDraft(draft.studyMaterial || null); setState("complete");
        }
      }
    }, 0);
    void loadTranscriptionUsage().then(setUsage).catch(() => undefined);
    void fetch("/api/transcribe", { cache: "no-store" }).then((response) => response.ok ? response.json() : null).then((value) => {
      if (value && typeof value.available === "boolean") setTranscriptionAvailable(value.available);
    }).catch(() => undefined);
    return () => window.clearTimeout(supportTimer);
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (stateRef.current !== "recording" || recorderRef.current?.state !== "recording") return;
      setElapsed((current) => {
        const next = Math.min(current + 1, recordingLimitRef.current);
        elapsedRef.current = next;
        if (next >= recordingLimitRef.current) window.setTimeout(() => finishRecordingRef.current(), 0);
        return next;
      });
      segmentElapsedRef.current += 1;
      if (segmentElapsedRef.current >= LECTURE_SEGMENT_SECONDS && recorderRef.current?.state === "recording") {
        stopReasonRef.current = "rotate";
        recorderRef.current.stop();
      }
    }, 1_000);
    return () => window.clearInterval(timer);
  }, []);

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
    const totalDurationSeconds = Math.max(1, durations.reduce((sum, duration) => sum + duration, 0));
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
        await checkpointAudio(segments, durations);
        setProgress({ current: index + 1, total: segments.length });
      }
      const lifecycle = await finishTranscription(requestIdRef.current, "complete");
      await deleteLectureAudioDraft().catch(() => undefined);
      setUsage(lifecycle.usage);
      const addition = completedTextsRef.current.join("\n\n").trim();
      const base = appendBaseRef.current;
      setRawTranscript(base ? appendTranscriptText(base.rawTranscript, addition) : addition);
      setTranscript(base ? appendTranscriptText(base.editedTranscript, addition) : addition);
      setTranscriptSegments([...(base?.transcriptSegments || []), ...completedTextsRef.current.map((text, index) => ({ text, durationSeconds: Math.max(1, durations[index] || 1) }))]);
      setSaveState("idle");
      if (base) setChapterCollection((current) => current.chapters.length ? { ...current, stale: true } : current);
      setState("complete");
      trackProductEvent("first_generation_completed", { sourceType: "lecture", studyMode: "transcription" });
      trackProductEvent("first_value_reached", { sourceType: "lecture", studyMode: "transcription" });
      segmentsRef.current = []; durationsRef.current = []; chunksRef.current = []; retryIndexRef.current = 0; setHasRetainedAudio(false);
      setNotice(base ? "New recording added. Review and save the updated transcript; regenerate any notes made from the earlier version." : "Transcript ready. You can edit it before saving.");
      appendBaseRef.current = null;
    } catch (caught) {
      if (caught instanceof TranscriptionRequestError && caught.usage && "monthlyUsedSeconds" in caught.usage) setUsage(caught.usage as TranscriptionUsageSummary);
      setError(caught instanceof Error ? caught.message : "We couldn't transcribe this lecture. Your audio remains in this tab for retry.");
      setState("error");
    }
  }, [checkpointAudio]);

  const beginRecorder = useCallback((stream: MediaStream, preferredMime: string) => {
    chunksRef.current = [];
    const recorder = preferredMime ? new MediaRecorder(stream, { mimeType: preferredMime }) : new MediaRecorder(stream);
    recorderRef.current = recorder;
    mimeRef.current = recorder.mimeType || preferredMime || "audio/webm";
    recorder.ondataavailable = (event) => {
      if (!event.data.size) return;
      chunksRef.current.push(event.data);
      const partial = new Blob(chunksRef.current, { type: mimeRef.current });
      if (partial.size) void checkpointAudio([...segmentsRef.current, partial], [...durationsRef.current, Math.max(1, segmentElapsedRef.current)], segmentsRef.current.length);
    };
    recorder.onerror = () => { setError("The browser stopped recording unexpectedly. Your completed audio segments are still available."); setState("error"); stopTracks(); };
    recorder.onstop = async () => {
      const reason = stopReasonRef.current;
      const blob = new Blob(chunksRef.current, { type: mimeRef.current });
      if (blob.size && reason !== "cancel") {
        segmentsRef.current.push(blob);
        durationsRef.current.push(Math.max(1, segmentElapsedRef.current));
        setHasRetainedAudio(true);
      }
      chunksRef.current = [];
      segmentElapsedRef.current = 0;
      if (reason !== "cancel") await checkpointAudio(segmentsRef.current, durationsRef.current, segmentsRef.current.length - 1);
      // Stop can be requested while the previous segment is being finalized.
      // Use the latest intent so that the complete recording is transcribed.
      const finalReason = stopReasonRef.current;
      if (finalReason === "cancel") return;
      if (finalReason === "rotate" && stateRef.current === "recording" && stream.active) {
        stopReasonRef.current = "finish";
        beginRecorderRef.current(stream, preferredMime);
        return;
      }
      if (finalReason === "finish" || (reason === "rotate" && !stream.active)) {
        stopTracks();
        void transcribe([...segmentsRef.current], [...durationsRef.current], retryIndexRef.current);
      }
    };
    recorder.start(1_000);
  }, [checkpointAudio, stopTracks, transcribe]);

  useEffect(() => { beginRecorderRef.current = beginRecorder; }, [beginRecorder]);

  async function startRecording(append = false) {
    if (!supported || usage?.limitReached || ["requesting", "recording", "paused", "processing", "transcribing"].includes(stateRef.current)) return;
    if (append && (stateRef.current !== "complete" || !transcript.trim() || elapsedRef.current >= planRecordingSeconds || (usage && usage.monthlyRemainingSeconds < 1))) return;
    const base: LectureAudioDraftBase | null = append ? { rawTranscript, editedTranscript: transcript, transcriptSegments, durationSeconds: elapsedRef.current, savedLectureId } : null;
    appendBaseRef.current = base;
    appendWasSavedRef.current = saveState === "saved";
    recordingLimitRef.current = Math.min(planRecordingSeconds, (base?.durationSeconds || 0) + (usage?.monthlyRemainingSeconds ?? planRecordingSeconds));
    setRecordingLimitSeconds(recordingLimitRef.current);
    stateRef.current = "requesting";
    trackProductEvent("source_selected", { sourceType: "lecture" });
    setState("requesting"); setError(""); setNotice("");
    if (!append) { setElapsed(0); elapsedRef.current = 0; setTranscript(""); setRawTranscript(""); setTranscriptSegments([]); }
    segmentsRef.current = []; durationsRef.current = []; completedTextsRef.current = []; retryIndexRef.current = 0; setHasRetainedAudio(false);
    requestIdRef.current = crypto.randomUUID(); if (!append) saveKeyRef.current = crypto.randomUUID(); titleRef.current = title;
    try {
      await deleteLectureAudioDraft().catch(() => undefined);
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
      streamRef.current = stream;
      stream.getAudioTracks().forEach((track) => { track.onended = () => { if (["recording", "paused"].includes(stateRef.current)) { setError("Microphone access ended. Stop and transcribe the audio captured so far."); setState("error"); } }; });
      const mime = negotiateRecordingMimeType((type) => MediaRecorder.isTypeSupported(type));
      stopReasonRef.current = "finish";
      beginRecorder(stream, mime);
      stateRef.current = "recording";
      setState("recording");
      if (append) setSaveState("idle");
      trackProductEvent("lecture_recording_started", { sourceType: "lecture" });
      trackProductEvent("first_source_added", { sourceType: "lecture" });
      trackProductEvent("first_study_session_started", { sourceType: "lecture", studyMode: "transcription" });
    } catch (caught) {
      stopTracks();
      const denied = caught instanceof DOMException && (caught.name === "NotAllowedError" || caught.name === "SecurityError");
      setError(denied ? "Microphone permission was blocked. Allow microphone access in your browser settings, then try again." : "Buddy AI couldn't access a microphone. Check that one is connected and not in use elsewhere.");
      stateRef.current = append ? "complete" : "error";
      setState(stateRef.current);
      if (append) { setSaveState(appendWasSavedRef.current ? "saved" : "idle"); appendBaseRef.current = null; }
    }
  }

  function pauseRecording() {
    if (recorderRef.current?.state !== "recording") return;
    recorderRef.current.pause(); stateRef.current = "paused"; setState("paused");
  }

  function resumeRecording() {
    if (recorderRef.current?.state !== "paused") return;
    recorderRef.current.resume(); stateRef.current = "recording"; setState("recording");
  }

  function finishRecording() {
    const recorder = recorderRef.current;
    if (!recorder) return;
    if (recorder.state === "inactive" && !(stateRef.current === "recording" && stopReasonRef.current === "rotate")) return;
    setConfirmStop(false); stateRef.current = "processing"; setState("processing"); stopReasonRef.current = "finish";
    if (recorder.state !== "inactive") recorder.stop();
    trackProductEvent("lecture_recording_completed", { sourceType: "lecture", durationBucket: analyticsDuration(elapsedRef.current), success: true });
  }
  useEffect(() => { finishRecordingRef.current = finishRecording; });

  async function cancelRecording() {
    if (!window.confirm("Cancel this recording and discard its unsent audio?")) return;
    const recorder = recorderRef.current;
    stopReasonRef.current = "cancel";
    if (recorder && recorder.state !== "inactive") {
      const stopped = new Promise<void>((resolve) => recorder.addEventListener("stop", () => resolve(), { once: true }));
      recorder.stop();
      await stopped;
    }
    stopTracks();
    await checkpointWriteRef.current.catch(() => undefined);
    if (requestIdRef.current) { try { await finishTranscription(requestIdRef.current, "cancel"); } catch { /* No reservation may exist yet. */ } }
    await deleteLectureAudioDraft().catch(() => undefined);
    setRecoveredAudio(null);
    segmentsRef.current = []; durationsRef.current = []; chunksRef.current = []; completedTextsRef.current = []; setHasRetainedAudio(false);
    const base = appendBaseRef.current;
    if (base) {
      setElapsed(base.durationSeconds); elapsedRef.current = base.durationSeconds;
      setRawTranscript(base.rawTranscript); setTranscript(base.editedTranscript); setTranscriptSegments(base.transcriptSegments); setSavedLectureId(base.savedLectureId);
      setSaveState(appendWasSavedRef.current ? "saved" : "idle");
    } else { setElapsed(0); elapsedRef.current = 0; }
    appendBaseRef.current = null;
    setError(""); setNotice(base ? "Additional recording discarded. Your earlier transcript is unchanged." : ""); stateRef.current = base ? "complete" : "idle"; setState(stateRef.current);
  }

  function retryTranscription() {
    if (!segmentsRef.current.length) { setState("idle"); setError(""); return; }
    void transcribe([...segmentsRef.current], [...durationsRef.current], retryIndexRef.current);
  }

  async function resumeRecoveredTranscription() {
    const draft = recoveredAudio;
    if (!draft) return;
    appendBaseRef.current = draft.base || null;
    appendWasSavedRef.current = false;
    requestIdRef.current = draft.requestId; saveKeyRef.current = draft.saveKey; segmentsRef.current = [...draft.segments]; durationsRef.current = [...draft.durations]; completedTextsRef.current = [...draft.completedTexts]; retryIndexRef.current = draft.retryIndex;
    elapsedRef.current = draft.durationSeconds; titleRef.current = draft.title; setElapsed(draft.durationSeconds); setTitle(draft.title); setHasRetainedAudio(true); setRecoveredAudio(null);
    if (draft.base) { setRawTranscript(draft.base.rawTranscript); setTranscript(draft.base.editedTranscript); setTranscriptSegments(draft.base.transcriptSegments); setSavedLectureId(draft.base.savedLectureId); }
    void transcribe([...draft.segments], [...draft.durations], draft.retryIndex);
  }

  async function discardRecoveredAudio() {
    if (!window.confirm("Discard this recovered lecture audio? This cannot be undone.")) return;
    if (recoveredAudio?.requestId) { try { await finishTranscription(recoveredAudio.requestId, "cancel"); } catch { /* No active quota reservation may exist. */ } }
    await deleteLectureAudioDraft().catch(() => undefined);
    setRecoveredAudio(null);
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
        ? { lecture: await updateLectureRequest(savedLectureId, { title: title.trim(), rawTranscript, editedTranscript: transcript, durationSeconds: elapsed, transcriptSegments }) }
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
    setState("idle"); setElapsed(0); elapsedRef.current = 0; setTranscript(""); setRawTranscript(""); setTranscriptSegments([]); setChapterCollection(EMPTY_CHAPTER_COLLECTION); setError(""); setNotice(""); setProgress({ current: 0, total: 0 }); setSaveState("idle"); titleRef.current = defaultTitle(); setTitle(titleRef.current); setHasRetainedAudio(false); setRecoveredAudio(null);
    requestIdRef.current = ""; saveKeyRef.current = ""; completedTextsRef.current = []; setSavedLectureId(""); setNotesDraft(null); setStudyDraft(null);
    appendBaseRef.current = null;
    void deleteLectureAudioDraft().catch(() => undefined);
  }

  const active = state === "recording" || state === "paused";
  const canContinue = state === "complete" && Boolean(transcript.trim()) && elapsed < planRecordingSeconds && (!usage || usage.monthlyRemainingSeconds > 0) && !usage?.limitReached && transcriptionAvailable !== false;
  const wordCount = useMemo(() => countTranscriptWords(transcript), [transcript]);

  return (
    <main className="app-shell lecture-shell">
      <AppHeader user={user} signInPath={signInPath} signOutPath={signOutPath} />
      <section className="lecture-page">
        <header className="lecture-heading">
          <span className="step-label">Lecture capture</span>
          <h1>Record your lecture</h1>
          <p>Capture the lecture, review the transcript, then turn it into study notes.</p>
          <div className="lecture-steps" aria-label="How it works"><span><b>1</b> Record</span><span><b>2</b> Review transcript</span><span><b>3</b> Create notes</span></div>
        </header>

        <section className="lecture-card" aria-labelledby="recorder-heading">
          <div className="lecture-card-heading"><div><h2 id="recorder-heading">New recording</h2><p>Up to {Math.round(planRecordingSeconds / 60)} minutes · English and mixed-language speech</p></div>{usage && <span className={usage.limitReached ? "lecture-usage reached" : "lecture-usage"}><strong>{Math.floor(usage.monthlyRemainingSeconds / 60).toLocaleString()}</strong> / {Math.round(usage.monthlyLimitSeconds / 60).toLocaleString()} min this month</span>}</div>
          <label className="lecture-title"><span>Lecture title</span><input value={title} maxLength={100} disabled={active || state === "requesting" || state === "processing" || state === "transcribing"} onChange={(event) => { titleRef.current = event.target.value; setTitle(event.target.value); }} /></label>
          {recoveredAudio && state === "idle" && <div className="lecture-notice" role="status"><b>Unfinished lecture audio found on this device.</b><p>{formatRecordingTime(recoveredAudio.durationSeconds)} recorded · saved locally in this browser. The last second before interruption may be missing.</p><div className="recorder-actions"><button className="primary-button" type="button" onClick={() => void resumeRecoveredTranscription()}>Resume transcription</button><button className="text-button" type="button" onClick={() => void discardRecoveredAudio()}>Discard audio</button></div></div>}
          {transcriptionAvailable === false && <div className="lecture-error" role="alert"><b>Transcription is not configured</b><p>Add GROQ_API_KEY or OPENAI_API_KEY to the server environment and restart the app before recording a lecture.</p></div>}

          {supported === false ? <div className="lecture-error" role="alert"><b>Recording isn’t supported in this browser.</b><p>Use a current version of Chrome, Edge, Firefox, or Safari on a secure connection.</p></div> : (
            <div className={`recorder-stage ${state}`}>
              <div className="recording-orb" aria-hidden="true"><span /></div>
              <strong className="recording-time">{formatRecordingTime(elapsed)}</strong>
              <p className="recording-state" aria-live="polite">
                {state === "idle" && "Ready when you are"}
                {state === "requesting" && "Waiting for microphone permission…"}
                {state === "recording" && "Recording in progress"}
                {state === "paused" && "Recording paused"}
                {state === "processing" && "Preparing secure audio segments…"}
                {state === "transcribing" && `Transcribing segment ${Math.min(progress.current + 1, progress.total)} of ${progress.total}…`}
                {state === "error" && "Recording needs attention"}
                {state === "complete" && "Transcript complete"}
              </p>
              {elapsed >= Math.min(LECTURE_WARNING_SECONDS, Math.max(60, recordingLimitSeconds - 300)) && active && <p className="duration-warning" role="status">This recording will stop automatically at {Math.round(recordingLimitSeconds / 60)} minutes total.</p>}
              <div className="recorder-actions">
                {(state === "idle" || (state === "error" && !hasRetainedAudio)) && <button className="primary-button record-button" type="button" disabled={!recoveryChecked || !supported || transcriptionAvailable === false || usage?.limitReached || !title.trim() || Boolean(recoveredAudio)} onClick={() => void startRecording()}><span aria-hidden="true">●</span> Start recording</button>}
                {state === "recording" && <><button className="secondary-button" type="button" onClick={pauseRecording}>Ⅱ Pause</button><button className="danger-button" type="button" onClick={() => setConfirmStop(true)}>■ Stop</button></>}
                {state === "paused" && <><button className="primary-button" type="button" onClick={resumeRecording}>▶ Resume</button><button className="danger-button" type="button" onClick={() => setConfirmStop(true)}>■ Stop</button></>}
                {active && <button className="text-button" type="button" onClick={() => void cancelRecording()}>Cancel recording</button>}
                {state === "error" && hasRetainedAudio && <><button className="primary-button" type="button" onClick={retryTranscription}>Retry transcription</button><button className="text-button" type="button" onClick={() => void cancelRecording()}>Discard audio</button></>}
                {canContinue && <button className="secondary-button" type="button" onClick={() => void startRecording(true)}>＋ Continue recording</button>}
              </div>
              {state === "idle" && <small className="permission-note">We’ll ask for microphone access when you start. A temporary audio copy stays on this device for recovery and is removed after transcription or when you discard it.</small>}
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
              {canContinue && <button className="secondary-button" type="button" onClick={() => { document.getElementById("recorder-heading")?.scrollIntoView({ behavior: "smooth", block: "start" }); void startRecording(true); }}>＋ Continue recording</button>}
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
