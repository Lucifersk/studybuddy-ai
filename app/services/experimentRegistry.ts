import type { ExperimentDefinition, ExperimentKey, ExperimentOverride, ExperimentRegistry } from "./experimentTypes.ts";

const TEN_THOUSAND_BASIS_POINTS = 10_000;

export const EXPERIMENTS = {
  onboarding_primary_cta: {
    id: "onboarding_primary_cta_v1",
    key: "onboarding_primary_cta",
    status: "draft",
    hypothesis: "A more direct first-study CTA increases first value within 24 hours.",
    variants: ["control", "direct_cta"],
    control: "control",
    allocation: { control: 5_000, direct_cta: 5_000 },
    surface: "onboarding_quick_start",
    exclusionGroup: "onboarding_entry",
    assignmentMode: "server_or_first_exposure",
    primaryMetric: "first_value_reached",
    secondaryMetrics: ["first_source_added", "signup_completed"],
    guardrailMetrics: ["generation_failure_rate", "onboarding_abandonment"],
    attributionWindowHours: 24,
    minimumDurationDays: 7,
    minimumExposedUsers: 200,
  },
  try_sample_visibility: {
    id: "try_sample_visibility_v1", key: "try_sample_visibility", status: "draft",
    hypothesis: "A less prominent sample option clarifies the primary source choices without reducing first value.",
    variants: ["control", "deemphasized"], control: "control", allocation: { control: 5_000, deemphasized: 5_000 },
    surface: "onboarding_sample", exclusionGroup: "onboarding_entry", assignmentMode: "server_or_first_exposure",
    primaryMetric: "first_value_reached", secondaryMetrics: ["first_source_added"], guardrailMetrics: ["generation_failure_rate", "onboarding_abandonment"],
    attributionWindowHours: 24, minimumDurationDays: 7, minimumExposedUsers: 200,
  },
  signup_after_value_copy: {
    id: "signup_after_value_copy_v1", key: "signup_after_value_copy", status: "draft",
    hypothesis: "Progress-preserving signup copy increases account creation after first value.",
    variants: ["control", "progress_copy"], control: "control", allocation: { control: 5_000, progress_copy: 5_000 },
    surface: "signup_after_value", exclusionGroup: "signup_after_value", assignmentMode: "server_or_first_exposure",
    primaryMetric: "signup_completed_after_value", secondaryMetrics: ["signup_completed"], guardrailMetrics: ["study_session_completion_rate"],
    attributionWindowHours: 24, minimumDurationDays: 7, minimumExposedUsers: 200,
  },
  dashboard_primary_cta: {
    id: "dashboard_primary_cta_v1", key: "dashboard_primary_cta", status: "draft",
    hypothesis: "A contextual primary action increases completed study actions.",
    variants: ["control", "contextual"], control: "control", allocation: { control: 5_000, contextual: 5_000 },
    surface: "dashboard_primary_action", exclusionGroup: "dashboard_primary", assignmentMode: "server",
    primaryMetric: "study_action_completed", secondaryMetrics: ["start_studying_clicked"], guardrailMetrics: ["dashboard_abandonment"],
    attributionWindowHours: 24, minimumDurationDays: 14, minimumExposedUsers: 300,
  },
  pricing_value_copy: {
    id: "pricing_value_copy_v1", key: "pricing_value_copy", status: "draft",
    hypothesis: "Learning-value pricing copy increases trusted subscription activation without misleading users.",
    variants: ["control", "learning_value"], control: "control", allocation: { control: 9_000, learning_value: 1_000 },
    surface: "pricing_value_proposition", exclusionGroup: "pricing", assignmentMode: "server",
    primaryMetric: "subscription_activated", secondaryMetrics: ["upgrade_clicked", "checkout_started"], guardrailMetrics: ["subscription_cancellation_rate", "refund_rate", "d7_retention"],
    attributionWindowHours: 168, minimumDurationDays: 14, minimumExposedUsers: 500,
  },
  limit_reached_copy: {
    id: "limit_reached_copy_v1", key: "limit_reached_copy", status: "draft",
    hypothesis: "Specific, truthful upgrade copy improves subscription activation after a limit is reached.",
    variants: ["control", "study_sessions"], control: "control", allocation: { control: 9_000, study_sessions: 1_000 },
    surface: "limit_reached_prompt", exclusionGroup: "upgrade_prompt", assignmentMode: "server",
    primaryMetric: "subscription_activated", secondaryMetrics: ["upgrade_cta_clicked"], guardrailMetrics: ["next_day_return", "study_content_preservation"],
    attributionWindowHours: 168, minimumDurationDays: 14, minimumExposedUsers: 500,
  },
  ask_buddy_discovery: {
    id: "ask_buddy_discovery_v1", key: "ask_buddy_discovery", status: "draft",
    hypothesis: "Contextual Ask Buddy copy increases completed tutor responses for eligible lectures.",
    variants: ["control", "confusion_prompt"], control: "control", allocation: { control: 5_000, confusion_prompt: 5_000 },
    surface: "lecture_ask_buddy", exclusionGroup: "lecture_primary_action", assignmentMode: "server",
    primaryMetric: "ask_buddy_response_completed", secondaryMetrics: ["ask_buddy_opened"], guardrailMetrics: ["lecture_study_completion_rate"],
    attributionWindowHours: 24, minimumDurationDays: 14, minimumExposedUsers: 300,
  },
} as const satisfies ExperimentRegistry;

export const EXPERIMENT_KEYS = Object.freeze(Object.keys(EXPERIMENTS) as ExperimentKey[]);

function isDate(value: string | undefined) {
  return value === undefined || Number.isFinite(Date.parse(value));
}

export function validateExperimentDefinition<K extends ExperimentKey>(definition: ExperimentDefinition<K>) {
  const variants = [...definition.variants] as string[];
  if (!/^[a-z][a-z0-9_]{2,39}$/.test(definition.key) || !/^[a-z][a-z0-9_]{2,39}$/.test(definition.id)) throw new Error("Experiment key or ID is invalid.");
  if (new Set(variants).size !== variants.length || variants.length < 2 || !variants.includes(definition.control)) throw new Error(`Experiment ${definition.key} needs unique variants and a control.`);
  const allocationKeys = Object.keys(definition.allocation);
  const allocationValues = Object.values(definition.allocation) as number[];
  const allocationTotal = allocationValues.reduce((sum, value) => sum + value, 0);
  if (allocationKeys.length !== variants.length || variants.some((variant) => !allocationKeys.includes(variant)) || allocationTotal !== TEN_THOUSAND_BASIS_POINTS || allocationValues.some((value) => !Number.isInteger(value) || value < 0)) throw new Error(`Experiment ${definition.key} allocation must total 10,000 basis points.`);
  if (!isDate(definition.startedAt) || !isDate(definition.endedAt)) throw new Error(`Experiment ${definition.key} has an invalid date.`);
  if (definition.status === "running" && !definition.startedAt) throw new Error(`Running experiment ${definition.key} needs startedAt.`);
  if (definition.status === "completed" && (!definition.endedAt || !definition.winner || !variants.includes(definition.winner))) throw new Error(`Completed experiment ${definition.key} needs an end date and winner.`);
  if (!Number.isFinite(definition.attributionWindowHours) || definition.attributionWindowHours <= 0 || !Number.isInteger(definition.minimumDurationDays) || definition.minimumDurationDays < 1 || !Number.isInteger(definition.minimumExposedUsers) || definition.minimumExposedUsers < 1) throw new Error(`Experiment ${definition.key} measurement settings are invalid.`);
  return definition;
}

export function validateExperimentRegistry(registry: ExperimentRegistry = EXPERIMENTS) {
  const ids = new Set<string>();
  for (const key of Object.keys(registry) as ExperimentKey[]) {
    const definition = registry[key] as unknown as ExperimentDefinition<typeof key>;
    if (definition.key !== key || ids.has(definition.id)) throw new Error("Experiment registry keys and IDs must be unique.");
    validateExperimentDefinition(definition);
    ids.add(definition.id);
  }
  return true;
}

function parseOverrides(raw: string | undefined): Partial<Record<ExperimentKey, ExperimentOverride>> {
  if (!raw) return {};
  const parsed = JSON.parse(raw) as unknown;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Experiment overrides must be an object.");
  const result: Partial<Record<ExperimentKey, ExperimentOverride>> = {};
  for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
    if (!EXPERIMENT_KEYS.includes(key as ExperimentKey) || !value || typeof value !== "object" || Array.isArray(value)) throw new Error("Experiment override is invalid.");
    const row = value as Record<string, unknown>;
    if (Object.keys(row).some((property) => !["status", "allocation", "startedAt", "endedAt", "winner"].includes(property))) throw new Error("Experiment override contains an unknown field.");
    if (row.status !== undefined && !["draft", "running", "paused", "completed"].includes(String(row.status))) throw new Error("Experiment override status is invalid.");
    if (row.allocation !== undefined && (!row.allocation || typeof row.allocation !== "object" || Array.isArray(row.allocation))) throw new Error("Experiment override allocation is invalid.");
    for (const property of ["startedAt", "endedAt", "winner"] as const) if (row[property] !== undefined && typeof row[property] !== "string") throw new Error("Experiment override lifecycle value is invalid.");
    result[key as ExperimentKey] = {
      ...(row.status ? { status: row.status as ExperimentOverride["status"] } : {}),
      ...(row.allocation ? { allocation: row.allocation as Record<string, number> } : {}),
      ...(row.startedAt ? { startedAt: String(row.startedAt) } : {}),
      ...(row.endedAt ? { endedAt: String(row.endedAt) } : {}),
      ...(row.winner ? { winner: String(row.winner) } : {}),
    };
  }
  return result;
}

export function effectiveExperiment<K extends ExperimentKey>(key: K, rawOverrides = process.env.BUDDY_EXPERIMENT_OVERRIDES): ExperimentDefinition<K> {
  const base = EXPERIMENTS[key] as unknown as ExperimentDefinition<K>;
  try {
    validateExperimentRegistry();
    const override = parseOverrides(rawOverrides)[key];
    const candidate = {
      ...base,
      ...(override?.status ? { status: override.status } : {}),
      ...(override?.allocation ? { allocation: override.allocation } : {}),
      ...(override?.startedAt ? { startedAt: override.startedAt } : {}),
      ...(override?.endedAt ? { endedAt: override.endedAt } : {}),
      ...(override?.winner ? { winner: override.winner } : {}),
    } as ExperimentDefinition<K>;
    validateExperimentDefinition(candidate);
    return candidate;
  } catch {
    return { ...base, status: "paused", allocation: Object.fromEntries(base.variants.map((variant) => [variant, variant === base.control ? TEN_THOUSAND_BASIS_POINTS : 0])) } as ExperimentDefinition<K>;
  }
}

export function experimentById(id: string) {
  return EXPERIMENT_KEYS.map((key) => EXPERIMENTS[key] as unknown as ExperimentDefinition<typeof key>).find((definition) => definition.id === id) ?? null;
}

export function experimentKeysInGroup(group: string, except: ExperimentKey) {
  return EXPERIMENT_KEYS.filter((key) => key !== except && EXPERIMENTS[key].exclusionGroup === group);
}
