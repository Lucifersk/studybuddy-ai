import { effectiveExperiment } from "./experimentRegistry.ts";
import type { ExperimentAssignment, ExperimentDefinition, ExperimentKey } from "./experimentTypes.ts";

export function stableExperimentBucket(experimentKey: string, identity: string) {
  const value = `${experimentKey}:${identity}`;
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % 10_000;
}

export function allocatedVariant<K extends ExperimentKey>(definition: ExperimentDefinition<K>, identity: string) {
  const bucket = stableExperimentBucket(definition.key, identity);
  let boundary = 0;
  for (const variant of definition.variants) {
    boundary += definition.allocation[variant];
    if (bucket < boundary) return variant;
  }
  return definition.control;
}

export function controlExperimentAssignment<K extends ExperimentKey>(definition: ExperimentDefinition<K>, shouldExpose = false, excluded = false): ExperimentAssignment<K> {
  return { experimentId: definition.id, experimentKey: definition.key, variant: definition.control, surface: definition.surface, status: definition.status, shouldExpose, excluded };
}

export function assignmentForDefinition<K extends ExperimentKey>(definition: ExperimentDefinition<K>, identity: string | null): ExperimentAssignment<K> {
  if (definition.status === "completed") return { ...controlExperimentAssignment(definition), variant: definition.winner ?? definition.control };
  if (definition.status !== "running" || !identity) return controlExperimentAssignment(definition, definition.status === "running" && !identity);
  return { experimentId: definition.id, experimentKey: definition.key, variant: allocatedVariant(definition, identity), surface: definition.surface, status: definition.status, shouldExpose: true, excluded: false };
}

export function configuredExperimentAssignment<K extends ExperimentKey>(key: K, identity: string | null, rawOverrides?: string): ExperimentAssignment<K> {
  return assignmentForDefinition(effectiveExperiment(key, rawOverrides), identity);
}

export function hasMutualExclusionConflict(definition: ExperimentDefinition, assignedExperimentIds: Iterable<string>, siblingIds: Iterable<string>) {
  if (!definition.exclusionGroup) return false;
  const assigned = new Set(assignedExperimentIds);
  for (const id of siblingIds) if (assigned.has(id)) return true;
  return false;
}
