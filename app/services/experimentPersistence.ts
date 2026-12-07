import { allocatedVariant, controlExperimentAssignment } from "./experimentAssignment.ts";
import { effectiveExperiment, experimentById, experimentKeysInGroup, EXPERIMENTS } from "./experimentRegistry.ts";
import type { ExperimentAssignment, ExperimentDefinition, ExperimentKey, ExperimentSurface } from "./experimentTypes.ts";
import type { D1DatabaseLike } from "./studyPersistence.ts";
import type { ProductAnalyticsEventName, SafeAnalyticsProperties } from "./productAnalyticsTypes.ts";
import type { UsageActor } from "./usagePersistence.ts";

type AssignmentRow = {
  experiment_id: string;
  experiment_key: ExperimentKey;
  actor_key: string;
  user_id: string | null;
  guest_id: string | null;
  variant: string;
  assigned_at: number;
  exposed_at: number | null;
  surface: ExperimentSurface | null;
};

function guestActorKey(guestId: string) {
  return `guest:${guestId}`;
}

function assignmentFromRow<K extends ExperimentKey>(definition: ExperimentDefinition<K>, row: AssignmentRow): ExperimentAssignment<K> | null {
  if (!definition.variants.includes(row.variant as never)) return null;
  return {
    experimentId: definition.id,
    experimentKey: definition.key,
    variant: row.variant as ExperimentAssignment<K>["variant"],
    surface: definition.surface,
    status: definition.status,
    shouldExpose: definition.status === "running",
    excluded: false,
  };
}

async function findAssignment(db: D1DatabaseLike, experimentId: string, actorKey: string) {
  return db.prepare(`SELECT experiment_id,experiment_key,actor_key,user_id,guest_id,variant,assigned_at,exposed_at,surface
    FROM experiment_assignments WHERE experiment_id=? AND actor_key=? LIMIT 1`).bind(experimentId, actorKey).first<AssignmentRow>();
}

async function findGuestAssignment(db: D1DatabaseLike, experimentId: string, guestId: string) {
  return db.prepare(`SELECT experiment_id,experiment_key,actor_key,user_id,guest_id,variant,assigned_at,exposed_at,surface
    FROM experiment_assignments WHERE experiment_id=? AND (guest_id=? OR actor_key=?) LIMIT 1`)
    .bind(experimentId, guestId, guestActorKey(guestId)).first<AssignmentRow>();
}

async function insertAssignment(db: D1DatabaseLike, actor: UsageActor, experimentId: string, experimentKey: ExperimentKey, variant: string, now: number, source?: AssignmentRow) {
  await db.prepare(`INSERT OR IGNORE INTO experiment_assignments
    (id,experiment_id,experiment_key,actor_key,user_id,guest_id,variant,assigned_at,exposed_at,surface,updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
    .bind(crypto.randomUUID(), experimentId, experimentKey, actor.actorKey, actor.userId, actor.guestId, variant, source?.assigned_at ?? now, source?.exposed_at ?? null, source?.surface ?? null, now).run();
  return findAssignment(db, experimentId, actor.actorKey);
}

async function exclusionConflict(db: D1DatabaseLike, key: ExperimentKey, actorKey: string) {
  const definition = effectiveExperiment(key);
  if (!definition.exclusionGroup) return false;
  for (const siblingKey of experimentKeysInGroup(definition.exclusionGroup, key)) {
    const sibling = effectiveExperiment(siblingKey);
    if (sibling.status !== "running") continue;
    if (await findAssignment(db, sibling.id, actorKey)) return true;
  }
  return false;
}

export async function resolveExperimentAssignment<K extends ExperimentKey>(db: D1DatabaseLike, actor: UsageActor, key: K, options: { priorGuestId?: string | null; now?: number; rawOverrides?: string } = {}): Promise<ExperimentAssignment<K>> {
  const definition = effectiveExperiment(key, options.rawOverrides);
  if (definition.status === "completed") return { ...controlExperimentAssignment(definition), variant: definition.winner ?? definition.control };
  if (definition.status !== "running") return controlExperimentAssignment(definition);

  const current = await findAssignment(db, definition.id, actor.actorKey);
  const parsed = current && assignmentFromRow(definition, current);
  if (parsed) return parsed;

  if (actor.userId && options.priorGuestId) {
    const guest = await findGuestAssignment(db, definition.id, options.priorGuestId);
    if (guest && definition.variants.includes(guest.variant as never)) {
      const copied = await insertAssignment(db, actor, definition.id, key, guest.variant, options.now ?? Date.now(), guest);
      const assignment = copied && assignmentFromRow(definition, copied);
      if (assignment) return assignment;
    }
  }

  if (await exclusionConflict(db, key, actor.actorKey)) return controlExperimentAssignment(definition, false, true);
  const variant = allocatedVariant(definition, actor.actorKey);
  const saved = await insertAssignment(db, actor, definition.id, key, variant, options.now ?? Date.now());
  return (saved && assignmentFromRow(definition, saved)) ?? controlExperimentAssignment(definition);
}

export async function recordExperimentExposure(db: D1DatabaseLike, actor: UsageActor, properties: SafeAnalyticsProperties, options: { priorGuestId?: string | null; occurredAt?: number } = {}) {
  const definition = properties.experimentId ? experimentById(properties.experimentId) : null;
  if (!definition || definition.status === "completed") return null;
  const effective = effectiveExperiment(definition.key);
  if (effective.status !== "running" || properties.experimentSurface !== effective.surface || !properties.variant || !effective.variants.includes(properties.variant as never)) return null;
  const now = options.occurredAt ?? Date.now();
  let assignment = await findAssignment(db, effective.id, actor.actorKey);

  if (!assignment && actor.userId && options.priorGuestId) {
    const guest = await findGuestAssignment(db, effective.id, options.priorGuestId);
    if (guest) assignment = await insertAssignment(db, actor, effective.id, effective.key, guest.variant, now, guest);
  }
  if (!assignment && effective.assignmentMode === "server_or_first_exposure") assignment = await insertAssignment(db, actor, effective.id, effective.key, properties.variant, now);
  if (!assignment) {
    const resolved = await resolveExperimentAssignment(db, actor, effective.key, { priorGuestId: options.priorGuestId, now });
    assignment = await findAssignment(db, effective.id, actor.actorKey);
    if (resolved.variant !== properties.variant) return null;
  }
  if (!assignment || assignment.variant !== properties.variant) return null;
  if (assignment.exposed_at !== null) return null;

  await db.prepare(`UPDATE experiment_assignments SET exposed_at=COALESCE(exposed_at,?),surface=COALESCE(surface,?),updated_at=? WHERE experiment_id=? AND actor_key=?`)
    .bind(now, effective.surface, now, effective.id, actor.actorKey).run();
  return {
    dedupeKey: `experiment-exposure:${effective.id}:${actor.actorKey}`,
    properties: { experimentId: effective.id, variant: assignment.variant, experimentSurface: effective.surface } satisfies SafeAnalyticsProperties,
  };
}

export async function linkExperimentAssignments(db: D1DatabaseLike, guestId: string, actor: UsageActor, now = Date.now()) {
  if (!actor.userId) return;
  try {
    const rows = await db.prepare(`SELECT experiment_id,experiment_key,actor_key,user_id,guest_id,variant,assigned_at,exposed_at,surface
      FROM experiment_assignments WHERE guest_id=? OR actor_key=?`).bind(guestId, guestActorKey(guestId)).all<AssignmentRow>();
    for (const row of rows.results) {
      const definition = experimentById(row.experiment_id);
      if (!definition || !definition.variants.includes(row.variant as never)) continue;
      await insertAssignment(db, actor, row.experiment_id, definition.key, row.variant, now, row);
    }
  } catch {
    // Identity linking and signup must remain independent from experimentation.
  }
}

export async function experimentContextForOutcome(db: D1DatabaseLike, actor: UsageActor, eventName: ProductAnalyticsEventName, occurredAt: number): Promise<Pick<SafeAnalyticsProperties, "experimentId" | "variant">> {
  try {
    const rows = await db.prepare(`SELECT experiment_id,experiment_key,actor_key,user_id,guest_id,variant,assigned_at,exposed_at,surface
      FROM experiment_assignments WHERE actor_key=? AND exposed_at IS NOT NULL ORDER BY exposed_at DESC`).bind(actor.actorKey).all<AssignmentRow>();
    for (const row of rows.results) {
      const definition = experimentById(row.experiment_id);
      if (!definition || definition.primaryMetric !== eventName || !row.exposed_at) continue;
      if (occurredAt < row.exposed_at || occurredAt > row.exposed_at + definition.attributionWindowHours * 3_600_000) continue;
      if (!definition.variants.includes(row.variant as never)) continue;
      return { experimentId: definition.id, variant: row.variant };
    }
  } catch {
    // A missing/temporarily unavailable experiment store must not break analytics.
  }
  return {};
}

export const INITIAL_EXPERIMENT_QUEUE = Object.freeze([
  EXPERIMENTS.onboarding_primary_cta.key,
  EXPERIMENTS.try_sample_visibility.key,
  EXPERIMENTS.signup_after_value_copy.key,
  EXPERIMENTS.dashboard_primary_cta.key,
  EXPERIMENTS.pricing_value_copy.key,
  EXPERIMENTS.limit_reached_copy.key,
  EXPERIMENTS.ask_buddy_discovery.key,
] as const);
