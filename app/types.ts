export type StudyMode = "flashcards" | "quiz";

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
