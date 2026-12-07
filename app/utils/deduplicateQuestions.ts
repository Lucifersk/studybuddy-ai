import type { Flashcard, QuizQuestion } from "../types.ts";

export const LARGE_PDF_FLASHCARD_LIMIT = 36;
export const LARGE_PDF_QUIZ_LIMIT = 24;

export function normalizeQuestion(question: string) {
  return question
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function mergeRoundRobin<T extends { question: string }>(groups: T[][], limit: number) {
  const merged: T[] = [];
  const seen = new Set<string>();
  const maxLength = Math.max(0, ...groups.map((group) => group.length));

  for (let itemIndex = 0; itemIndex < maxLength && merged.length < limit; itemIndex += 1) {
    for (const group of groups) {
      const item = group[itemIndex];
      if (!item) continue;
      const normalized = normalizeQuestion(item.question);
      if (!normalized || seen.has(normalized)) continue;
      seen.add(normalized);
      merged.push(item);
      if (merged.length >= limit) break;
    }
  }
  return merged;
}

export function mergeFlashcardGroups(groups: Flashcard[][], limit = LARGE_PDF_FLASHCARD_LIMIT) {
  return mergeRoundRobin(groups, limit);
}

export function mergeQuizGroups(groups: QuizQuestion[][], limit = LARGE_PDF_QUIZ_LIMIT) {
  return mergeRoundRobin(groups, limit).filter((item) => item.options.length === 4 && item.correctIndex >= 0 && item.correctIndex <= 3);
}
