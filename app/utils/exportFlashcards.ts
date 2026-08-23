import type { Flashcard } from "../types";

export type ExportFlashcard = Pick<Flashcard, "question" | "answer">;
export type FlashcardExportFormat = "csv" | "anki";

export type FlashcardExportFile = {
  content: string;
  filename: string;
  mimeType: string;
};

const UTF8_BOM = "\uFEFF";
const FALLBACK_FILENAME = "buddy-ai-flashcards";
const MAX_FILENAME_BASE_LENGTH = 80;
const INVALID_FILENAME_CHARACTERS = new Set(['/','\\',':','*','?','"','<','>','|']);

function replaceUnsafeFilenameCharacters(value: string) {
  return Array.from(value, (character) => {
    const codePoint = character.codePointAt(0) ?? 0;
    return codePoint <= 31 || codePoint === 127 || INVALID_FILENAME_CHARACTERS.has(character) ? " " : character;
  }).join("");
}

export function sanitizeExportFilename(title: string, extension: "csv" | "txt") {
  const base = replaceUnsafeFilenameCharacters(title.normalize("NFKC"))
    .trim()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase()
    .slice(0, MAX_FILENAME_BASE_LENGTH)
    .replace(/-+$/g, "");

  return `${base || FALLBACK_FILENAME}.${extension}`;
}

export function protectCsvFormula(value: string) {
  return value.replace(/^([\t ]*)([=+\-@])/u, "$1'$2");
}

export function escapeCsvValue(value: string) {
  return `"${protectCsvFormula(value).replace(/"/g, '""')}"`;
}

export function exportFlashcardsToCsv(deckTitle: string, flashcards: readonly ExportFlashcard[]) {
  const rows = [
    ["Deck", "Question", "Answer"],
    ...flashcards.map((card) => [deckTitle, card.question, card.answer]),
  ];

  return `${UTF8_BOM}${rows.map((row) => row.map(escapeCsvValue).join(",")).join("\r\n")}\r\n`;
}

function escapeAnkiHtmlField(value: string) {
  const escaped = value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\t/g, "&#9;")
    .replace(/\r\n?/g, "\n")
    .replace(/\n/g, "<br>");

  return escaped.startsWith("#") ? `&#35;${escaped.slice(1)}` : escaped;
}

export function exportFlashcardsForAnki(flashcards: readonly ExportFlashcard[]) {
  const rows = flashcards.map((card) => `${escapeAnkiHtmlField(card.question)}\t${escapeAnkiHtmlField(card.answer)}`);
  return ["#separator:Tab", "#html:true", "#columns:Front\tBack", ...rows].join("\n") + "\n";
}

export function createFlashcardExport(deckTitle: string, flashcards: readonly ExportFlashcard[], format: FlashcardExportFormat): FlashcardExportFile {
  if (!flashcards.length) throw new Error("This study set doesn't contain any flashcards to export.");

  if (format === "csv") {
    return {
      content: exportFlashcardsToCsv(deckTitle, flashcards),
      filename: sanitizeExportFilename(deckTitle, "csv"),
      mimeType: "text/csv;charset=utf-8",
    };
  }

  return {
    content: exportFlashcardsForAnki(flashcards),
    filename: sanitizeExportFilename(`${deckTitle}-anki`, "txt"),
    mimeType: "text/plain;charset=utf-8",
  };
}

export function downloadFlashcardExport(file: FlashcardExportFile) {
  const objectUrl = URL.createObjectURL(new Blob([file.content], { type: file.mimeType }));
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = file.filename;
  anchor.hidden = true;
  document.body.append(anchor);

  try {
    anchor.click();
  } finally {
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1_000);
  }
}
