import type { StudyMode, StudySetSource } from "../types";
import type { PlanType } from "../utils/planConfig";

export type UsageSourceType = StudySetSource | "ocr" | "lecture";
export type GenerationUsageType = StudyMode | "lecture-notes" | "lecture-chapters" | "study-tutor";

export type UsageSummary = {
  plan: PlanType;
  planLabel: string;
  used: number;
  limit: number;
  remaining: number;
  reserved: number;
  resetAt: string;
  nearLimit: boolean;
  limitReached: boolean;
  baseRemaining?: number;
  bonusCreditsAvailable?: number;
  bonusCreditsReserved?: number;
};

export type TranscriptionUsageSummary = UsageSummary & {
  monthlyUsedSeconds: number;
  monthlyReservedSeconds: number;
  monthlyLimitSeconds: number;
  monthlyRemainingSeconds: number;
  monthlyResetAt: string;
  maxDurationSeconds: number;
};
export type LectureChatUsageSummary = UsageSummary;

export type TranscriptionUsageMetadata = {
  transcriptionRequestId: string;
  segmentCount: number;
  segmentIndex: number;
  durationSeconds: number;
  totalDurationSeconds: number;
  audioBytes: number;
  mimeType: string;
};

export type GenerationUsageMetadata = {
  generationRequestId: string;
  generationType: GenerationUsageType;
  sourceType: UsageSourceType;
  chunkCount: number;
  chunkIndex: number;
  pageCount: number | null;
};
