export type StudyMode = "flashcards" | "quiz";
export type MaterialSource = "manual" | "pdf";
export type PdfStudyMode = "complete" | "selected" | "first-2000";

export type PdfPage = {
  pageNumber: number;
  text: string;
  wordCount: number;
};

export type ExtractedPdf = {
  fileName: string;
  fileSize: number;
  pageCount: number;
  pages: PdfPage[];
  totalWordCount: number;
  combinedText: string;
};

export type PageRange = {
  start: number;
  end: number;
};

export type PdfProcessingProgress = {
  stage: "preparing" | "processing" | "combining";
  current: number;
  total: number;
};

export type Flashcard = {
  question: string;
  answer: string;
};

export type QuizQuestion = {
  question: string;
  options: string[];
  correctIndex: number;
};

export type GenerationResult = {
  items: Flashcard[] | QuizQuestion[];
  source: "ai" | "smart-fallback";
};
