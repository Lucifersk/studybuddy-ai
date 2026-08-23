export type MasteryStatus = "insufficient_data" | "needs_review" | "developing" | "good" | "strong";
export type LearningTrend = "improving" | "stable" | "needs_attention" | null;
export type LearningSource = "quiz" | "review" | "tutor";

export type NormalizedLearningSignal = {
  sourceType: LearningSource;
  outcome: string;
  value: number;
  weight: number;
  createdAt: number;
};

export type TopicInsight = {
  key: string;
  kind: "study-set" | "lecture" | "chapter";
  id: string;
  title: string;
  parentTitle: string | null;
  studySetId: string | null;
  lectureId: string | null;
  chapterId: string | null;
  score: number | null;
  status: MasteryStatus;
  trend: LearningTrend;
  confidence: "limited" | "growing" | "strong";
  signalCount: number;
  quizAccuracy: number | null;
  quizAnswerCount: number;
  reviewSuccessRate: number | null;
  reviewCount: number;
  hardAgainCount: number;
  tutorSignalCount: number;
  lastActivityAt: string | null;
  explanation: string;
  actions: Array<{ label: string; href: string; primary?: boolean }>;
};

export type LearningInsightsData = {
  generatedAt: string;
  overview: {
    topicsStudied: number;
    reviewsCompleted: number;
    quizAccuracy: number | null;
    cardsReviewed: number;
    needsReview: number;
    developing: number;
    strong: number;
  };
  recent: {
    days: 7;
    quizAccuracy: number | null;
    flashcardsReviewed: number;
    topicsImproved: number;
  };
  topics: TopicInsight[];
  weakTopics: TopicInsight[];
  strongTopics: TopicInsight[];
};

export type LearningInsightsSummary = Pick<LearningInsightsData, "overview" | "weakTopics" | "strongTopics">;
