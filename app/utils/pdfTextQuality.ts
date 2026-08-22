import type { ExtractedPdf, PdfPage } from "../types";
import { countWords } from "./studyMaterial.ts";

export type PdfTextAssessment = {
  usable: boolean;
  meaningfulPageCount: number;
  pagesNeedingOcr: number[];
  totalWordCount: number;
};

export function cleanupExtractedText(value: string) {
  const withoutControls = [...value].map((character) => {
    const code = character.charCodeAt(0);
    return (code <= 8 || code === 11 || code === 12 || (code >= 14 && code <= 31) || code === 127) ? " " : character;
  }).join("");
  return withoutControls
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function isUsablePageText(page: Pick<PdfPage, "text" | "wordCount">) {
  const text = cleanupExtractedText(page.text);
  const words = page.wordCount || countWords(text);
  if (words < 4 || text.length < 18) return false;
  if (/([^\p{L}\p{N}\s])\1{4,}/u.test(text)) return false;
  const visible = [...text].filter((character) => !/\s/u.test(character));
  if (!visible.length) return false;
  const meaningful = visible.filter((character) => /[\p{L}\p{N}\p{P}]/u.test(character)).length;
  const replacementCharacters = visible.filter((character) => character === "�").length;
  return meaningful / visible.length >= 0.72 && replacementCharacters / visible.length < 0.08;
}

export function assessPdfText(pdf: Pick<ExtractedPdf, "pageCount" | "pages" | "totalWordCount">): PdfTextAssessment {
  const meaningfulPages = pdf.pages.filter(isUsablePageText);
  const pagesNeedingOcr = pdf.pages.filter((page) => !isUsablePageText(page)).map((page) => page.pageNumber);
  const shortDocumentUsable = pdf.pageCount <= 2 && meaningfulPages.length >= 1 && pdf.totalWordCount >= 5;
  const normalDocumentUsable = pdf.totalWordCount >= 10 && meaningfulPages.length >= 1;
  return {
    usable: shortDocumentUsable || normalDocumentUsable,
    meaningfulPageCount: meaningfulPages.length,
    pagesNeedingOcr,
    totalWordCount: pdf.totalWordCount,
  };
}
