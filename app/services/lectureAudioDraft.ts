import type { LectureTranscriptSegmentInput } from "./lectureChapterTypes";

export type LectureAudioDraftBase = {
  rawTranscript: string;
  editedTranscript: string;
  transcriptSegments: LectureTranscriptSegmentInput[];
  durationSeconds: number;
  savedLectureId: string;
};

export type LectureAudioDraft = {
  key: "pending";
  title: string;
  requestId: string;
  saveKey: string;
  durationSeconds: number;
  segments: Blob[];
  durations: number[];
  completedTexts: string[];
  retryIndex: number;
  base?: LectureAudioDraftBase;
  updatedAt: number;
};

const DATABASE = "buddy-ai-lecture-audio";
const STORE = "drafts";
const SEGMENTS = "segments";
const KEY = "pending" as const;
type LectureAudioDraftRecord = Omit<LectureAudioDraft, "segments"> & { segmentCount: number };
type AudioSegmentRecord = { id: string; blob: Blob };

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") { reject(new Error("Browser storage is unavailable.")); return; }
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE, { keyPath: "key" });
      if (!request.result.objectStoreNames.contains(SEGMENTS)) request.result.createObjectStore(SEGMENTS, { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Could not open browser storage."));
  });
}

export async function saveLectureAudioDraft(draft: Omit<LectureAudioDraft, "key" | "updatedAt">, updatedSegmentIndex?: number) {
  const db = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction([STORE, SEGMENTS], "readwrite");
      transaction.objectStore(STORE).put({ key: KEY, title: draft.title, requestId: draft.requestId, saveKey: draft.saveKey, durationSeconds: draft.durationSeconds, durations: draft.durations, completedTexts: draft.completedTexts, retryIndex: draft.retryIndex, base: draft.base, segmentCount: draft.segments.length, updatedAt: Date.now() } satisfies LectureAudioDraftRecord);
      if (updatedSegmentIndex !== undefined && draft.segments[updatedSegmentIndex]) {
        transaction.objectStore(SEGMENTS).put({ id: `segment:${updatedSegmentIndex}`, blob: draft.segments[updatedSegmentIndex] } satisfies AudioSegmentRecord);
      }
      transaction.oncomplete = () => resolve();
      transaction.onabort = transaction.onerror = () => reject(transaction.error || new Error("Could not checkpoint lecture audio."));
    });
  } finally { db.close(); }
}

export async function loadLectureAudioDraft(): Promise<LectureAudioDraft | null> {
  const db = await openDatabase();
  try {
    const { record, segmentRecords } = await new Promise<{ record: LectureAudioDraftRecord | undefined; segmentRecords: AudioSegmentRecord[] }>((resolve, reject) => {
      const transaction = db.transaction([STORE, SEGMENTS], "readonly");
      let record: LectureAudioDraftRecord | undefined;
      let segmentRecords: AudioSegmentRecord[] = [];
      transaction.objectStore(STORE).get(KEY).onsuccess = (event) => { record = (event.target as IDBRequest<LectureAudioDraftRecord | undefined>).result; };
      transaction.objectStore(SEGMENTS).getAll().onsuccess = (event) => { segmentRecords = (event.target as IDBRequest<AudioSegmentRecord[]>).result; };
      transaction.oncomplete = () => resolve({ record, segmentRecords });
      transaction.onabort = transaction.onerror = () => reject(transaction.error || new Error("Could not read lecture recovery data."));
    });
    if (!record || record.key !== KEY || typeof record.title !== "string" || typeof record.requestId !== "string" || !/^[a-zA-Z0-9_-]{8,128}$/.test(record.requestId) || typeof record.saveKey !== "string"
      || !Number.isInteger(record.durationSeconds) || record.durationSeconds < 1 || record.durationSeconds > 10_800
      || !Number.isInteger(record.segmentCount) || record.segmentCount < 1 || record.segmentCount > 360
      || !Array.isArray(record.durations) || record.durations.length !== record.segmentCount || !record.durations.every((duration) => Number.isInteger(duration) && duration > 0 && duration <= record.durationSeconds)
      || !Array.isArray(record.completedTexts) || record.completedTexts.length > record.segmentCount || !record.completedTexts.every((text) => typeof text === "string")
      || !Number.isInteger(record.retryIndex) || record.retryIndex < 0 || record.retryIndex > record.segmentCount || record.retryIndex > record.completedTexts.length
      || (record.base !== undefined && (!record.base || typeof record.base !== "object" || typeof record.base.rawTranscript !== "string" || typeof record.base.editedTranscript !== "string" || !Array.isArray(record.base.transcriptSegments) || !Number.isInteger(record.base.durationSeconds) || record.base.durationSeconds < 1 || typeof record.base.savedLectureId !== "string"))) return null;
    const segments = segmentRecords.filter((segment) => /^segment:\d+$/.test(segment.id)).sort((a, b) => Number(a.id.slice(8)) - Number(b.id.slice(8)));
    if (segments.length !== record.segmentCount || segments.some((segment, index) => segment.id !== `segment:${index}` || !(segment.blob instanceof Blob) || segment.blob.size === 0)) return null;
    return { key: KEY, title: record.title, requestId: record.requestId, saveKey: record.saveKey, durationSeconds: record.durationSeconds, durations: record.durations, completedTexts: record.completedTexts, retryIndex: record.retryIndex, base: record.base, updatedAt: record.updatedAt, segments: segments.map((segment) => segment.blob) };
  } finally { db.close(); }
}

export async function deleteLectureAudioDraft() {
  const db = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction([STORE, SEGMENTS], "readwrite");
      transaction.objectStore(STORE).clear(); transaction.objectStore(SEGMENTS).clear();
      transaction.oncomplete = () => resolve();
      transaction.onabort = transaction.onerror = () => reject(transaction.error || new Error("Could not delete lecture recovery data."));
    });
  } finally { db.close(); }
}
