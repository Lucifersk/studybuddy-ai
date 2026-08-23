import type { Difficulty } from "../types";
import type { MasteryStatus } from "./learningAnalyticsTypes";

export type AdaptiveScopeType = "weak_topics" | "study_set" | "lecture" | "chapter" | "mixed";
export type AdaptiveResult = "correct" | "incorrect" | "skipped";

export type AdaptiveCandidate = {
  id: string;
  topicKey: string;
  topicTitle: string;
  difficulty: Difficulty;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  hint: string;
  studySetId: string | null;
  lectureId: string | null;
  chapterId: string | null;
  usedCount: number;
  lastUsedAt: number | null;
  masteryStatus: MasteryStatus;
  unresolvedMistakeCount: number;
};

export type AdaptivePerformance = {
  questionId: string;
  topicKey: string;
  difficulty: Difficulty;
  result: AdaptiveResult;
  hintUsed: boolean;
};

export type AdaptiveQuestion = Omit<AdaptiveCandidate, "correctIndex" | "usedCount" | "lastUsedAt" | "masteryStatus" | "unresolvedMistakeCount">;

export type AdaptiveFeedback = {
  result: AdaptiveResult;
  correctIndex: number;
  correctAnswer: string;
  explanation: string;
  hintUsed: boolean;
};

export type AdaptiveSessionResponse = {
  session: { id: string; scopeType: AdaptiveScopeType; targetQuestionCount: number; answeredCount: number; startingDifficulty: Difficulty; currentDifficulty: Difficulty; completed: boolean; planTaskId: string | null };
  question: AdaptiveQuestion | null;
  feedback?: AdaptiveFeedback;
  summary?: AdaptiveSummary;
};

export type AdaptiveMistake = { question: string; options: string[]; selectedIndex: number | null; correctIndex: number; explanation: string; result: "incorrect" | "skipped"; topicTitle: string; difficulty: Difficulty };
export type AdaptiveSummary = {
  attempted: number;
  correct: number;
  incorrect: number;
  skipped: number;
  accuracy: number | null;
  topics: Array<{ key: string; title: string; correct: number; incorrect: number; skipped: number; state: "Improving" | "Needs More Practice" | "Practiced" }>;
  mistakes: AdaptiveMistake[];
};
