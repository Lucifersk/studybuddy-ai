export type LectureNotesDepth = "concise" | "standard" | "detailed";
export type LectureNotesSourceType = "lecture" | "simplification" | "ai_example";

export type LectureNotesConcept = {
  title: string;
  explanation: string;
  detailedPoints: string[];
  simpleExplanation: string;
  whyItMatters: string;
  commonConfusion: string | null;
  connections: string[];
  activeRecallQuestions: string[];
};

export type LectureNotesDefinition = {
  term: string;
  definition: string;
  simpleWords: string | null;
  sourceType: "lecture" | "simplification";
};

export type LectureNotesExample = {
  title: string;
  explanation: string;
  sourceType: "lecture" | "ai_example";
};

export type LectureNotesCheckQuestion = {
  question: string;
  answer: string;
};

export type LectureNotesDocument = {
  version: 1;
  overview: string;
  keyConcepts: LectureNotesConcept[];
  definitions: LectureNotesDefinition[];
  detailedNotes: string[];
  lecturerExamples: LectureNotesExample[];
  buddyExamples: LectureNotesExample[];
  importantFacts: string[];
  emphasizedPoints: string[];
  keyTakeaways: string[];
  checkUnderstanding: LectureNotesCheckQuestion[];
  unclearPoints: string[];
};

export type SavedLectureNotes = {
  id: string;
  lectureId: string;
  notesDepth: LectureNotesDepth;
  subject: string;
  examType: string;
  includeBuddyExamples: boolean;
  notes: LectureNotesDocument;
  provider: string;
  model: string | null;
  createdAt: string;
  updatedAt: string;
};

export type LectureNotesGenerationInput = {
  transcript: string;
  depth: LectureNotesDepth;
  subject: string;
  examType: string;
  includeBuddyExamples: boolean;
};

export type LectureChunkExtraction = {
  overview: string;
  concepts: Array<{ title: string; explanation: string; details: string[] }>;
  definitions: Array<{ term: string; definition: string }>;
  lecturerExamples: Array<{ title: string; explanation: string }>;
  importantFacts: string[];
  emphasizedPoints: string[];
  unclearPoints: string[];
};
