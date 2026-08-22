import assert from "node:assert/strict";
import test from "node:test";
import { MAX_OCR_PAGES, countPagesNeedingOcr, pagesForOcrMode, trimPagesToWordLimit } from "../app/utils/pdfOcr.ts";
import { assessPdfText, cleanupExtractedText, isUsablePageText } from "../app/utils/pdfTextQuality.ts";

function page(pageNumber, text, extractionMethod = text ? "digital" : "none") {
  return { pageNumber, text, wordCount: text.trim() ? text.trim().split(/\s+/).length : 0, extractionMethod };
}

function pdf(pages) {
  return {
    fileName: "fixture.pdf",
    fileSize: 1000,
    pageCount: pages.length,
    pages,
    totalWordCount: pages.reduce((total, item) => total + item.wordCount, 0),
    combinedText: pages.map((item) => item.text).filter(Boolean).join("\n\n"),
    extractionMethod: "digital",
    ocrPageCount: 0,
  };
}

const useful = "Cells contain organized structures that perform essential functions for living organisms.";

test("digital text quality accepts useful short PDFs and rejects metadata noise", () => {
  assert.equal(isUsablePageText(page(1, useful)), true);
  assert.equal(isUsablePageText(page(1, "PDF v1.4")), false);
  assert.equal(isUsablePageText(page(1, "������������������������")), false);
  assert.equal(assessPdfText(pdf([page(1, "Five useful printed words here today.")])).usable, true);
});

test("OCR detection identifies scanned and mixed pages without rejecting digital pages", () => {
  const digital = assessPdfText(pdf([page(1, useful), page(2, `${useful} More useful material follows here.`)]));
  assert.equal(digital.usable, true);
  assert.deepEqual(digital.pagesNeedingOcr, []);

  const scanned = assessPdfText(pdf([page(1, ""), page(2, "Document metadata")]));
  assert.equal(scanned.usable, false);
  assert.deepEqual(scanned.pagesNeedingOcr, [1, 2]);

  const mixed = assessPdfText(pdf([page(1, useful), page(2, ""), page(3, useful)]));
  assert.equal(mixed.usable, true);
  assert.deepEqual(mixed.pagesNeedingOcr, [2]);
});

test("OCR cleanup removes control noise without rewriting punctuation", () => {
  assert.equal(cleanupExtractedText("  Cell\u0000 theory\t explains life.\r\n\r\n\r\nNext line!  "), "Cell theory explains life.\n\nNext line!");
});

test("selected-page OCR plans preserve page numbers and only count missing pages", () => {
  const pages = Array.from({ length: 20 }, (_, index) => page(index + 1, index % 2 === 0 ? useful : ""));
  const candidate = pdf(pages);
  const selected = pagesForOcrMode(candidate, "selected", { start: 5, end: 10 });
  assert.deepEqual(selected.map((item) => item.pageNumber), [5, 6, 7, 8, 9, 10]);
  assert.equal(countPagesNeedingOcr(candidate, "selected", { start: 5, end: 10 }), 3);
  assert.throws(() => pagesForOcrMode(candidate, "selected", { start: 0, end: 10 }), /Choose pages/);
});

test("complete scans expose the 30-page OCR boundary without silent truncation", () => {
  const candidate = pdf(Array.from({ length: 54 }, (_, index) => page(index + 1, "")));
  assert.equal(countPagesNeedingOcr(candidate, "complete", { start: 1, end: 54 }), 54);
  assert.equal(countPagesNeedingOcr(candidate, "first-2000", { start: 1, end: 54 }), MAX_OCR_PAGES);
  assert.equal(MAX_OCR_PAGES, 30);
});

test("first-2,000 trimming keeps page metadata and stops exactly at the word limit", () => {
  const pages = [
    { ...page(4, Array.from({ length: 1_250 }, (_, index) => `alpha${index}`).join(" "), "ocr"), ocrConfidence: 91 },
    { ...page(5, Array.from({ length: 1_000 }, (_, index) => `beta${index}`).join(" "), "ocr"), ocrConfidence: 87 },
    page(6, useful, "digital"),
  ];
  const trimmed = trimPagesToWordLimit(pages, 2_000);
  assert.deepEqual(trimmed.map((item) => item.pageNumber), [4, 5, 6]);
  assert.equal(trimmed.reduce((total, item) => total + item.wordCount, 0), 2_000);
  assert.equal(trimmed[0].ocrConfidence, 91);
  assert.equal(trimmed[1].wordCount, 750);
  assert.equal(trimmed[2].extractionMethod, "none");
});
