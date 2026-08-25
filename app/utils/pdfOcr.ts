import type { ExtractedPdf, OcrProgress, PageRange, PdfPage, PdfStudyMode } from "../types";
import { countWords } from "./studyMaterial.ts";
import { cleanupExtractedText, isUsablePageText } from "./pdfTextQuality.ts";
import { MAX_PDF_BYTES, MAX_PDF_PAGES } from "./pdfExtractor.ts";

export const MAX_OCR_PAGES = 30;
export const OCR_RENDER_MAX_DIMENSION = 2400;
export const OCR_RENDER_SCALE = 2;

export class OcrCancelledError extends Error {
  constructor() {
    super("OCR was cancelled.");
    this.name = "OcrCancelledError";
  }
}

export class OcrLimitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OcrLimitError";
  }
}

export class OcrPageError extends Error {
  readonly pageNumber: number;
  readonly totalPages: number;

  constructor(pageNumber: number, totalPages: number) {
    super(`We couldn't read page ${pageNumber} of ${totalPages}. Try again.`);
    this.name = "OcrPageError";
    this.pageNumber = pageNumber;
    this.totalPages = totalPages;
  }
}

function assertRange(range: PageRange, pageCount: number) {
  if (!Number.isInteger(range.start) || !Number.isInteger(range.end) || range.start < 1 || range.end < range.start || range.end > pageCount) {
    throw new Error(`Choose pages between 1 and ${pageCount}.`);
  }
}

export function pagesForOcrMode(pdf: ExtractedPdf, mode: PdfStudyMode, range: PageRange) {
  if (mode === "selected") {
    assertRange(range, pdf.pageCount);
    return pdf.pages.filter((page) => page.pageNumber >= range.start && page.pageNumber <= range.end);
  }
  return pdf.pages;
}

export function countPagesNeedingOcr(pdf: ExtractedPdf, mode: PdfStudyMode, range: PageRange, maxOcrPages = MAX_OCR_PAGES) {
  const pages = pagesForOcrMode(pdf, mode, range);
  if (mode === "first-2000") return Math.min(maxOcrPages, pages.filter((page) => !isUsablePageText(page)).length);
  return pages.filter((page) => !isUsablePageText(page)).length;
}

function ensureNotCancelled(signal: AbortSignal) {
  if (signal.aborted) throw new OcrCancelledError();
}

function withCancellation<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  ensureNotCancelled(signal);
  return new Promise<T>((resolve, reject) => {
    const cancel = () => reject(new OcrCancelledError());
    signal.addEventListener("abort", cancel, { once: true });
    promise.then(
      (value) => { signal.removeEventListener("abort", cancel); resolve(value); },
      (error) => { signal.removeEventListener("abort", cancel); reject(error); },
    );
  });
}

export function trimPagesToWordLimit(pages: PdfPage[], limit: number) {
  let remaining = limit;
  return pages.map((page) => {
    if (remaining <= 0) return { ...page, text: "", wordCount: 0, extractionMethod: "none" as const };
    const words = page.text.split(/\s+/).filter(Boolean);
    const text = words.slice(0, remaining).join(" ");
    remaining -= countWords(text);
    return { ...page, text, wordCount: countWords(text) };
  });
}

function resultFromPages(candidate: ExtractedPdf, pages: PdfPage[], ocrConfidences: number[]) {
  const combinedText = pages.map((page) => page.text).filter(Boolean).join("\n\n").trim();
  const totalWordCount = pages.reduce((total, page) => total + page.wordCount, 0);
  const ocrPageCount = pages.filter((page) => page.extractionMethod === "ocr").length;
  const digitalPageCount = pages.filter((page) => page.extractionMethod === "digital" && page.wordCount > 0).length;
  const extractionMethod = ocrPageCount > 0 && digitalPageCount > 0 ? "hybrid" : ocrPageCount > 0 ? "ocr" : "digital";
  return {
    ...candidate,
    pages,
    combinedText,
    totalWordCount,
    extractionMethod,
    ocrPageCount,
    ocrAverageConfidence: ocrConfidences.length
      ? Math.round(ocrConfidences.reduce((total, confidence) => total + confidence, 0) / ocrConfidences.length)
      : undefined,
  } satisfies ExtractedPdf;
}

export async function ocrPdfPages(
  file: File,
  candidate: ExtractedPdf,
  mode: PdfStudyMode,
  range: PageRange,
  signal: AbortSignal,
  onProgress: (progress: OcrProgress) => void,
  limits: { maxBytes?: number; maxPages?: number; maxOcrPages?: number } = {},
): Promise<ExtractedPdf> {
  const maxBytes = Math.min(limits.maxBytes ?? MAX_PDF_BYTES, 25 * 1024 * 1024);
  const maxPages = Math.min(limits.maxPages ?? MAX_PDF_PAGES, 200);
  const maxOcrPages = Math.min(limits.maxOcrPages ?? MAX_OCR_PAGES, 60);
  if (file.size > maxBytes) throw new Error(`This PDF is too large for your plan. Please upload a PDF smaller than ${Math.floor(maxBytes / 1024 / 1024)} MB.`);
  if (candidate.pageCount > maxPages) throw new Error(`This PDF has ${candidate.pageCount} pages. Your current plan supports up to ${maxPages} PDF pages.`);
  const selectedPages = pagesForOcrMode(candidate, mode, range);
  const missingPages = selectedPages.filter((page) => !isUsablePageText(page));
  if (mode !== "first-2000" && missingPages.length > maxOcrPages) {
    throw new OcrLimitError(`This selection has ${missingPages.length} scanned pages. Your current plan can scan up to ${maxOcrPages} pages at a time. Choose a smaller range or compare plans.`);
  }

  ensureNotCancelled(signal);
  onProgress({ stage: "preparing", current: 0, total: Math.min(missingPages.length, maxOcrPages), pageNumber: null });
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
  const { createWorker } = await import("tesseract.js");
  const loadingTask = pdfjs.getDocument({ data: await file.arrayBuffer() });
  const pdf = await loadingTask.promise;
  let worker: Awaited<ReturnType<typeof createWorker>> | null = null;
  let workerTerminated = false;
  let activeRenderTask: { cancel: () => void } | null = null;
  let ocrIndex = 0;
  const confidences: number[] = [];
  const selectedNumbers = new Set(selectedPages.map((page) => page.pageNumber));
  const outputPages: PdfPage[] = candidate.pages.map((page) => selectedNumbers.has(page.pageNumber)
    ? { ...page }
    : { ...page, text: "", wordCount: 0, extractionMethod: "none" });

  const terminateWorker = async () => {
    if (!worker || workerTerminated) return;
    workerTerminated = true;
    await worker.terminate().catch(() => undefined);
  };
  const cancel = () => {
    activeRenderTask?.cancel();
    void terminateWorker();
  };
  signal.addEventListener("abort", cancel);

  try {
    const ensureWorker = async () => {
      if (worker) return worker;
      const workerPromise = createWorker("eng", undefined, {
        workerPath: "/ocr/worker.min.js",
        corePath: "/ocr/tesseract-core-lstm.js",
        langPath: "/ocr",
        workerBlobURL: false,
        gzip: true,
      });
      try {
        worker = await withCancellation(workerPromise, signal);
      } catch (error) {
        void workerPromise.then((createdWorker) => createdWorker.terminate()).catch(() => undefined);
        throw error;
      }
      ensureNotCancelled(signal);
      await worker.setParameters({ preserve_interword_spaces: "1", user_defined_dpi: "220" });
      return worker;
    };

    let accumulatedWords = 0;
    for (const selectedPage of selectedPages) {
      ensureNotCancelled(signal);
      const target = outputPages[selectedPage.pageNumber - 1];
      if (isUsablePageText(target)) {
        accumulatedWords += target.wordCount;
      } else {
        if (mode === "first-2000" && ocrIndex >= maxOcrPages) {
          throw new OcrLimitError(`Buddy AI reached your ${maxOcrPages}-page scan limit before finding 2,000 words. Choose a smaller range or paste the text manually.`);
        }
        ocrIndex += 1;
        onProgress({ stage: "reading", current: ocrIndex, total: Math.min(missingPages.length, maxOcrPages), pageNumber: selectedPage.pageNumber });
        let canvas: HTMLCanvasElement | null = null;
        let page: Awaited<ReturnType<typeof pdf.getPage>> | null = null;
        try {
          const activeWorker = await ensureWorker();
          page = await pdf.getPage(selectedPage.pageNumber);
          const baseViewport = page.getViewport({ scale: 1 });
          const scale = Math.max(1.25, Math.min(OCR_RENDER_SCALE, OCR_RENDER_MAX_DIMENSION / Math.max(baseViewport.width, baseViewport.height)));
          const viewport = page.getViewport({ scale });
          canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.round(viewport.width));
          canvas.height = Math.max(1, Math.round(viewport.height));
          const context = canvas.getContext("2d", { alpha: false });
          if (!context) throw new Error("Canvas is unavailable.");
          const renderTask = page.render({ canvas, canvasContext: context, viewport });
          activeRenderTask = renderTask;
          await renderTask.promise;
          activeRenderTask = null;
          ensureNotCancelled(signal);
          const recognized = await withCancellation(activeWorker.recognize(canvas), signal);
          ensureNotCancelled(signal);
          const text = cleanupExtractedText(recognized.data.text || "");
          const confidence = Number.isFinite(recognized.data.confidence) ? recognized.data.confidence : 0;
          target.text = text;
          target.wordCount = countWords(text);
          target.extractionMethod = "ocr";
          target.ocrConfidence = Math.round(confidence);
          confidences.push(confidence);
          accumulatedWords += target.wordCount;
        } catch {
          if (signal.aborted) throw new OcrCancelledError();
          throw new OcrPageError(selectedPage.pageNumber, candidate.pageCount);
        } finally {
          activeRenderTask = null;
          page?.cleanup();
          if (canvas) {
            canvas.width = 0;
            canvas.height = 0;
            canvas.remove();
          }
        }
      }
      if (mode === "first-2000" && accumulatedWords >= 2000) break;
    }

    const finalPages = mode === "first-2000" ? trimPagesToWordLimit(outputPages, 2000) : outputPages;
    const result = resultFromPages(candidate, finalPages, confidences);
    const activePageCount = mode === "selected" ? range.end - range.start + 1 : candidate.pageCount;
    const minimumWords = activePageCount <= 2 ? 5 : 10;
    if (result.totalWordCount < minimumWords) {
      throw new Error("We couldn't read enough text from this PDF. Try a clearer printed scan or paste the notes manually.");
    }
    return result;
  } finally {
    signal.removeEventListener("abort", cancel);
    await terminateWorker();
    await loadingTask.destroy().catch(() => undefined);
  }
}
