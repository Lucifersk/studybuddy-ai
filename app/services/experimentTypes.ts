import type { ProductAnalyticsEventName } from "./productAnalyticsTypes.ts";

export type ExperimentStatus = "draft" | "running" | "paused" | "completed";
export type ExperimentAssignmentMode = "server" | "server_or_first_exposure";

export type ExperimentVariantMap = {
  onboarding_primary_cta: "control" | "direct_cta";
  try_sample_visibility: "control" | "deemphasized";
  signup_after_value_copy: "control" | "progress_copy";
  dashboard_primary_cta: "control" | "contextual";
  pricing_value_copy: "control" | "learning_value";
  limit_reached_copy: "control" | "study_sessions";
  ask_buddy_discovery: "control" | "confusion_prompt";
};

export type ExperimentKey = keyof ExperimentVariantMap;
export type ExperimentVariant<K extends ExperimentKey = ExperimentKey> = ExperimentVariantMap[K];
export type ExperimentSurface =
  | "onboarding_quick_start"
  | "onboarding_sample"
  | "signup_after_value"
  | "dashboard_primary_action"
  | "pricing_value_proposition"
  | "limit_reached_prompt"
  | "lecture_ask_buddy";

export type ExperimentDefinition<K extends ExperimentKey = ExperimentKey> = {
  id: string;
  key: K;
  status: ExperimentStatus;
  hypothesis: string;
  variants: readonly ExperimentVariantMap[K][];
  control: ExperimentVariantMap[K];
  allocation: Record<ExperimentVariantMap[K], number>;
  surface: ExperimentSurface;
  exclusionGroup: string | null;
  assignmentMode: ExperimentAssignmentMode;
  primaryMetric: ProductAnalyticsEventName;
  secondaryMetrics: readonly ProductAnalyticsEventName[];
  guardrailMetrics: readonly string[];
  attributionWindowHours: number;
  minimumDurationDays: number;
  minimumExposedUsers: number;
  startedAt?: string;
  endedAt?: string;
  winner?: ExperimentVariantMap[K];
};

export type ExperimentRegistry = {
  [K in ExperimentKey]: ExperimentDefinition<K>;
};

export type ExperimentAssignment<K extends ExperimentKey = ExperimentKey> = {
  experimentId: string;
  experimentKey: K;
  variant: ExperimentVariantMap[K];
  surface: ExperimentSurface;
  status: ExperimentStatus;
  shouldExpose: boolean;
  excluded: boolean;
};

export type ExperimentOverride = {
  status?: ExperimentStatus;
  allocation?: Record<string, number>;
  startedAt?: string;
  endedAt?: string;
  winner?: string;
};
