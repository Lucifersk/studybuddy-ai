import type { LectureChatUsageSummary } from "./usageTypes.ts";

export type LectureTutorScope = "lecture" | "chapter";
export type LectureTutorMode = "explanation" | "socratic" | "hint" | "active-recall" | "evaluation" | "teach-back" | "absent";

export type LectureTutorSourceRef = {
  label: string;
  chapterTitle: string | null;
  startTimeSeconds: number | null;
  startTextOffset: number;
  endTextOffset: number;
};

export type LectureTutorMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  sources: LectureTutorSourceRef[];
  mode: LectureTutorMode | null;
  createdAt: string;
};

export type LectureConversationSummary = {
  id: string;
  title: string;
  scope: LectureTutorScope;
  chapterId: string | null;
  chapterTitle: string | null;
  createdAt: string;
  updatedAt: string;
};

export type LectureConversationDetail = LectureConversationSummary & { messages: LectureTutorMessage[] };

export type LectureTutorIndexStatus = {
  status: "missing" | "ready" | "stale";
  chunkCount: number;
  updatedAt: string | null;
};

export type LectureTutorBootstrap = {
  conversations: LectureConversationSummary[];
  index: LectureTutorIndexStatus;
  usage: LectureChatUsageSummary;
};

export type LectureTutorReply = {
  conversation: LectureConversationSummary;
  userMessage: LectureTutorMessage;
  assistantMessage: LectureTutorMessage;
  usage: LectureChatUsageSummary;
  index: LectureTutorIndexStatus;
};

export type RetrievedLectureChunk = LectureTutorSourceRef & {
  chunkId: string;
  position: number;
  chapterId: string | null;
  text: string;
  score: number;
};

export type TutorProviderResponse = {
  answer: string;
  mode: LectureTutorMode;
  followUpPrompt: string | null;
  diagnosticOutcome: "none" | "misconception" | "correct_teach_back";
};
