import test from "node:test";
import assert from "node:assert/strict";
import { LARGE_PDF_FLASHCARD_LIMIT, LARGE_PDF_QUIZ_LIMIT, mergeFlashcardGroups, mergeQuizGroups, normalizeQuestion } from "../app/utils/deduplicateQuestions.ts";
import { buildPdfPageSpans, chunkPdfPages, getSelectedPdfPages } from "../app/utils/pdfChunker.ts";
import { processPdfChunksSequentially } from "../app/utils/processPdfChunks.ts";
import { countWords, isManualMaterialValid, takeFirstWords } from "../app/utils/studyMaterial.ts";
import type { ExtractedPdf, PdfPage, QuizQuestion } from "../app/types.ts";

const words = (count: number, prefix = "word") => Array.from({ length: count }, (_, index) => `${prefix}${index}`).join(" ");
const page = (pageNumber: number, wordCount: number): PdfPage => ({ pageNumber, text: words(wordCount, `p${pageNumber}w`), wordCount, extractionMethod: "digital" });

test("manual notes keep the 2,000-word boundary", () => {
  assert.equal(isManualMaterialValid(words(500)), true);
  assert.equal(isManualMaterialValid(words(2000)), true);
  assert.equal(isManualMaterialValid(words(2001)), false);
  assert.equal(countWords(takeFirstWords(words(2500))), 2000);
});

test("PDF chunking prefers page boundaries and loses no words", () => {
  const pages = [page(1, 600), page(2, 600), page(3, 600), page(4, 600)];
  const chunks = chunkPdfPages(pages);
  assert.deepEqual(chunks.map((chunk) => chunk.pageNumbers), [[1, 2], [3, 4]]);
  assert.equal(chunks.reduce((total, chunk) => total + chunk.wordCount, 0), 2400);
  assert.equal(chunks.map((chunk) => chunk.text).join(" "), pages.map((item) => item.text).join(" "));
});

test("a single long page is safely split near 1,500 words", () => {
  const chunks = chunkPdfPages([page(1, 3200)]);
  assert.deepEqual(chunks.map((chunk) => chunk.wordCount), [1500, 1500, 200]);
  assert.equal(chunks.reduce((total, chunk) => total + chunk.wordCount, 0), 3200);
});

test("PDF source citations preserve original page numbers and joined-text offsets", () => {
  assert.deepEqual(buildPdfPageSpans([
    { pageNumber: 4, text: "First page text." },
    { pageNumber: 7, text: "" },
    { pageNumber: 9, text: "Later page text." },
  ]), [
    { pageNumber: 4, start: 0, end: 16 },
    { pageNumber: 9, start: 20, end: 36 },
  ]);
});

test("complete, selected range, and first-2,000 PDF modes are deterministic", () => {
  const pages = [page(1, 900), page(2, 900), page(3, 900)];
  const pdf: ExtractedPdf = {
    fileName: "notes.pdf",
    fileSize: 1000,
    pageCount: 3,
    pages,
    totalWordCount: 2700,
    combinedText: pages.map((item) => item.text).join("\n\n"),
    extractionMethod: "digital",
    ocrPageCount: 0,
  };
  assert.deepEqual(getSelectedPdfPages(pdf, "complete", { start: 1, end: 3 }).map((item) => item.pageNumber), [1, 2, 3]);
  assert.deepEqual(getSelectedPdfPages(pdf, "selected", { start: 2, end: 3 }).map((item) => item.pageNumber), [2, 3]);
  assert.equal(getSelectedPdfPages(pdf, "first-2000", { start: 1, end: 3 })[0].wordCount, 2000);
  assert.throws(() => getSelectedPdfPages(pdf, "selected", { start: 2, end: 4 }), /valid page range/);
});

test("question merging removes punctuation variants and preserves broad group coverage", () => {
  const groups = [
    [{ question: "What is DNA?", answer: "A" }, { question: "What is RNA?", answer: "B" }],
    [{ question: "What is DNA", answer: "duplicate" }, { question: "What is ATP?", answer: "C" }],
  ];
  const merged = mergeFlashcardGroups(groups);
  assert.deepEqual(merged.map((item) => item.question), ["What is DNA?", "What is RNA?", "What is ATP?"]);
  assert.equal(normalizeQuestion(" What   is DNA?! "), "what is dna");
  assert.ok(merged.length <= LARGE_PDF_FLASHCARD_LIMIT);
});

test("quiz merging keeps option arrays and correctIndex values unchanged", () => {
  const first: QuizQuestion = { question: "Question one?", options: ["A", "B", "C", "D"], correctIndex: 2 };
  const duplicate: QuizQuestion = { question: "Question one!", options: ["X", "Y", "Z", "W"], correctIndex: 0 };
  const second: QuizQuestion = { question: "Question two?", options: ["E", "F", "G", "H"], correctIndex: 3 };
  const merged = mergeQuizGroups([[first], [duplicate, second]]);
  assert.deepEqual(merged, [first, second]);
  assert.ok(merged.length <= LARGE_PDF_QUIZ_LIMIT);
});

test("chunk processing is sequential and can resume completed sections", async () => {
  let active = 0;
  let maxActive = 0;
  const visited: number[] = [];
  const progress: number[] = [];
  const results = await processPdfChunksSequentially(
    [0, 1, 2, 3],
    async (value) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      visited.push(value);
      await new Promise((resolve) => setTimeout(resolve, 2));
      active -= 1;
      return value * 10;
    },
    { completedResults: [0], onProgress: (index) => progress.push(index) },
  );
  assert.equal(maxActive, 1);
  assert.deepEqual(visited, [1, 2, 3]);
  assert.deepEqual(progress, [1, 2, 3]);
  assert.deepEqual(results, [0, 10, 20, 30]);
});
