export const MANUAL_WORD_LIMIT = 2000;

export function countWords(text: string) {
  return text.trim() ? text.trim().split(/\s+/).length : 0;
}

export function takeFirstWords(text: string, limit = MANUAL_WORD_LIMIT) {
  return text.trim().split(/\s+/).filter(Boolean).slice(0, limit).join(" ");
}

export function isManualMaterialValid(text: string) {
  const words = countWords(text);
  return words >= 5 && words <= MANUAL_WORD_LIMIT;
}
