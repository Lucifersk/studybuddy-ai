export const MAX_LECTURE_SECONDS = 90 * 60;
export const LECTURE_WARNING_SECONDS = 80 * 60;
// Short fixed segments keep each transcription request small while recording continues.
export const LECTURE_SEGMENT_SECONDS = 30;
// Leave room for multipart fields/headers under Vercel's 20 MiB body opt-in.
export const MAX_TRANSCRIPTION_SEGMENT_BYTES = 19 * 1024 * 1024;

export const RECORDING_MIME_TYPES = [
  "audio/webm;codecs=opus",
  "audio/mp4",
  "audio/ogg;codecs=opus",
] as const;

export function negotiateRecordingMimeType(isSupported: (mimeType: string) => boolean) {
  return RECORDING_MIME_TYPES.find(isSupported) ?? "";
}

export function formatRecordingTime(seconds: number) {
  const safe = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const remaining = safe % 60;
  const pair = (value: number) => String(value).padStart(2, "0");
  return hours > 0 ? `${pair(hours)}:${pair(minutes)}:${pair(remaining)}` : `${pair(minutes)}:${pair(remaining)}`;
}

export function countTranscriptWords(value: string) {
  return value.trim() ? value.trim().split(/\s+/).length : 0;
}

export function appendTranscriptText(existing: string, addition: string) {
  return [existing.trim(), addition.trim()].filter(Boolean).join("\n\n");
}

export function audioExtension(mimeType: string) {
  if (mimeType.includes("mp4")) return "m4a";
  if (mimeType.includes("ogg")) return "ogg";
  return "webm";
}
