import type { ExtractedPdf, PageRange, PdfPage, PdfStudyMode } from "../types.ts";
import { countWords, takeFirstWords } from "./studyMaterial.ts";

export const PDF_CHUNK_TARGET = 1500;

export function buildPdfPageSpans(pages: Array<Pick<PdfPage, "pageNumber" | "text">>) {
  let offset = 0;
  return pages.flatMap((page) => {
    const start = offset;
    const end = start + page.text.length;
    offset = end + 2;
    return page.text ? [{ pageNumber: page.pageNumber, start, end }] : [];
  });
}

export type PdfChunk = {
  text: string;
  pageNumbers: number[];
  wordCount: number;
};

function splitPage(page: PdfPage, targetWords: number): PdfChunk[] {
  const words = page.text.trim().split(/\s+/).filter(Boolean);
  const chunks: PdfChunk[] = [];
  for (let index = 0; index < words.length; index += targetWords) {
    const text = words.slice(index, index + targetWords).join(" ");
    if (text) chunks.push({ text, pageNumbers: [page.pageNumber], wordCount: countWords(text) });
  }
  return chunks;
}

export function getSelectedPdfPages(pdf: ExtractedPdf, mode: PdfStudyMode, range: PageRange): PdfPage[] {
  if (mode === "selected") {
    if (!Number.isInteger(range.start) || !Number.isInteger(range.end) || range.start < 1 || range.end < range.start || range.end > pdf.pageCount) {
      throw new Error(`Choose a valid page range between 1 and ${pdf.pageCount}.`);
    }
    return pdf.pages.filter((page) => page.pageNumber >= range.start && page.pageNumber <= range.end);
  }
  if (mode === "first-2000") {
    const text = takeFirstWords(pdf.combinedText);
    return [{ pageNumber: 1, text, wordCount: countWords(text), extractionMethod: pdf.extractionMethod === "ocr" ? "ocr" : "digital" }];
  }
  return pdf.pages;
}

export function chunkPdfPages(pages: PdfPage[], targetWords = PDF_CHUNK_TARGET): PdfChunk[] {
  if (targetWords < 100) throw new Error("PDF chunk size is too small.");
  const chunks: PdfChunk[] = [];
  let currentText: string[] = [];
  let currentPages: number[] = [];
  let currentWordCount = 0;

  const flush = () => {
    const text = currentText.join(" ").trim();
    if (text) chunks.push({ text, pageNumbers: [...currentPages], wordCount: currentWordCount });
    currentText = [];
    currentPages = [];
    currentWordCount = 0;
  };

  for (const page of pages) {
    if (!page.text.trim()) continue;
    if (page.wordCount > targetWords) {
      flush();
      chunks.push(...splitPage(page, targetWords));
      continue;
    }
    if (currentWordCount > 0 && currentWordCount + page.wordCount > targetWords) flush();
    currentText.push(page.text.trim());
    currentPages.push(page.pageNumber);
    currentWordCount += page.wordCount;
  }
  flush();
  return chunks;
}
