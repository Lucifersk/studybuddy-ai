import type { MaterialSource, StudyMode } from "../types";
import type { PlanType } from "../utils/planConfig";

export type UsageSourceType = MaterialSource | "ocr";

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
};

export type GenerationUsageMetadata = {
  generationRequestId: string;
  generationType: StudyMode;
  sourceType: UsageSourceType;
  chunkCount: number;
  chunkIndex: number;
  pageCount: number | null;
};
