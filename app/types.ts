export type StudyMode = "flashcards" | "quiz";
export type StudySetSource = "manual" | "pdf" | "lecture";
export type MaterialSource = StudySetSource | "lecture";
export type LectureRecordingState = "idle" | "requesting" | "recording" | "paused" | "processing" | "transcribing" | "complete" | "error";
export type PdfStudyMode = "complete" | "selected" | "first-2000";
export type PdfExtractionMethod = "digital" | "ocr" | "hybrid";
export type PdfPageExtractionMethod = "digital" | "ocr" | "none";
export type Difficulty = "easy" | "medium" | "hard";
export type SubjectChoice = "auto" | "biology" | "chemistry" | "physics" | "mathematics" | "computer-science" | "history" | "geography" | "business" | "economics" | "psychology" | "other";
export type ExamType = "general-revision" | "school-exam" | "university-exam" | "competitive-exam" | "interview-preparation" | "certification-exam";

export type GenerationSettings = {
  difficulty: Difficulty;
  subject: SubjectChoice;
  customSubject: string;
  examType: ExamType;
  flashcardCount: number;
  quizQuestionCount: number;
};

export type GenerationRequestSettings = {
  difficulty: Difficulty;
  subject: SubjectChoice;
  customSubject?: string;
  examType: ExamType;
  count: number;
};

export type GenerationChunkContext = {
  index: number;
  total: number;
};

export type PdfPage = {
  pageNumber: number;
  text: string;
  wordCount: number;
  extractionMethod: PdfPageExtractionMethod;
  ocrConfidence?: number;
};

export type ExtractedPdf = {
  fileName: string;
  fileSize: number;
  pageCount: number;
  pages: PdfPage[];
  totalWordCount: number;
  combinedText: string;
  extractionMethod: PdfExtractionMethod;
  ocrPageCount: number;
  ocrAverageConfidence?: number;
};

export type OcrProgress = {
  stage: "preparing" | "reading";
  current: number;
  total: number;
  pageNumber: number | null;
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

export type ReviewRating = "again" | "hard" | "good" | "easy";
export type ReviewStatus = "new" | "learning" | "review";

export type FlashcardReviewState = {
  flashcardId: string;
  status: ReviewStatus;
  easeFactor: number;
  intervalDays: number;
  repetitions: number;
  lastReviewedAt: string | null;
  nextReviewAt: string | null;
  totalReviews: number;
  correctReviews: number;
  incorrectReviews: number;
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
