import type { ExtractedPdf, PdfPage } from "../types";
import { countWords } from "./studyMaterial";

export const MAX_PDF_BYTES = 15 * 1024 * 1024;
export const MAX_PDF_PAGES = 100;

export async function extractTextFromPdf(file: File): Promise<ExtractedPdf> {
  if (file.size > MAX_PDF_BYTES) {
    throw new Error("This PDF is too large. Please upload a PDF smaller than 15 MB.");
  }
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

  const data = await file.arrayBuffer();
  const document = await pdfjs.getDocument({ data }).promise;
  if (document.numPages > MAX_PDF_PAGES) {
    throw new Error(`This PDF has ${document.numPages} pages. Buddy AI currently supports up to ${MAX_PDF_PAGES} pages at a time. Please upload a shorter PDF.`);
  }
  const pages: PdfPage[] = [];

  for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
    const page = await document.getPage(pageNumber);
    const content = await page.getTextContent();
    const text = content.items
      .map((item) => ("str" in item ? item.str : ""))
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
    pages.push({ pageNumber, text, wordCount: countWords(text) });
  }

  const combinedText = pages.map((page) => page.text).filter(Boolean).join("\n\n").trim();
  const totalWordCount = pages.reduce((total, page) => total + page.wordCount, 0);
  if (combinedText.length < 40 || totalWordCount < 10) {
    throw new Error("This looks like a scanned PDF with no readable text.");
  }
  return { fileName: file.name, fileSize: file.size, pageCount: document.numPages, pages, totalWordCount, combinedText };
}
