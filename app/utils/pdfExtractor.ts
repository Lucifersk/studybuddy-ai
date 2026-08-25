import type { ExtractedPdf, PdfPage } from "../types";
import { countWords } from "./studyMaterial.ts";
import { cleanupExtractedText, isUsablePageText } from "./pdfTextQuality.ts";

export const MAX_PDF_BYTES = 15 * 1024 * 1024;
export const MAX_PDF_PAGES = 100;

export async function extractTextFromPdf(file: File, limits: { maxBytes?: number; maxPages?: number } = {}): Promise<ExtractedPdf> {
  const maxBytes = Math.min(limits.maxBytes ?? MAX_PDF_BYTES, 25 * 1024 * 1024);
  const maxPages = Math.min(limits.maxPages ?? MAX_PDF_PAGES, 200);
  if (file.size > maxBytes) {
    throw new Error(`This PDF is too large for your plan. Please upload a PDF smaller than ${Math.floor(maxBytes / 1024 / 1024)} MB.`);
  }
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

  const data = await file.arrayBuffer();
  const loadingTask = pdfjs.getDocument({ data });
  const document = await loadingTask.promise;
  try {
    if (document.numPages > maxPages) {
      throw new Error(`This PDF has ${document.numPages} pages. Your current plan supports up to ${maxPages} pages at a time. Please upload a shorter PDF or compare plans.`);
    }
    const pages: PdfPage[] = [];

    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      const page = await document.getPage(pageNumber);
      try {
        const content = await page.getTextContent();
        const text = cleanupExtractedText(content.items.map((item) => ("str" in item ? item.str : "")).join(" "));
        const candidate = { pageNumber, text, wordCount: countWords(text), extractionMethod: "digital" as const };
        pages.push({ ...candidate, extractionMethod: isUsablePageText(candidate) ? "digital" : "none" });
      } finally {
        page.cleanup();
      }
    }

    const combinedText = pages.map((page) => page.text).filter(Boolean).join("\n\n").trim();
    const totalWordCount = pages.reduce((total, page) => total + page.wordCount, 0);
    return {
      fileName: file.name,
      fileSize: file.size,
      pageCount: document.numPages,
      pages,
      totalWordCount,
      combinedText,
      extractionMethod: "digital",
      ocrPageCount: 0,
    };
  } finally {
    await loadingTask.destroy().catch(() => undefined);
  }
}
