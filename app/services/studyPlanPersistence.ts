import { getLearningInsights } from "./learningAnalytics.ts";
import { StudyPersistenceError, type D1DatabaseLike } from "./studyPersistence.ts";
import type { PlannerDueGroup, PlannerTopic, StudyPlanData, StudyPlanDay, StudyPlanSource, StudyPlanTask, StudyPlanTaskStatus, StudyPlanTodaySummary, WeeklyAvailability } from "./studyPlanTypes.ts";
import { buildStudyPlanDays, normalizeAvailability, planDaysBetween } from "../utils/studyPlanner.ts";
import type { ProductAnalyticsEventName, SafeAnalyticsProperties } from "./productAnalyticsTypes.ts";

const ID_PATTERN = /^[A-Za-z0-9_-]{1,100}$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
type PlanRow = { id: string; title: string; mode: "exam" | "ongoing"; exam_date: string | null; status: "active" | "completed" | "archived"; default_daily_minutes: number; weekly_availability_json: string; selected_study_set_ids_json: string | null; created_at: number; updated_at: number };
type DayRow = { id: string; plan_id: string; plan_date: string; available_minutes: number; status: "upcoming" | "in_progress" | "completed" | "missed"; created_at: number; updated_at: number };
type TaskRow = { id: string; plan_day_id: string; task_type: StudyPlanTask["type"]; title: string; reason: string; estimated_minutes: number; priority: number; study_set_id: string | null; lecture_id: string | null; chapter_id: string | null; topic_key: string | null; status: StudyPlanTaskStatus; created_at: number; updated_at: number; completed_at: number | null };

async function safePlanAnalytics(db: D1DatabaseLike, userId: string, eventName: ProductAnalyticsEventName, properties: SafeAnalyticsProperties, dedupeKey: string, now: number) {
  try {
    const [{ trackServerEvent }, { actorForUser, resolveAuthenticatedPlan }] = await Promise.all([import("./productAnalyticsPersistence.ts"), import("./usagePersistence.ts")]);
    const actor = actorForUser(userId, await resolveAuthenticatedPlan(db, userId, now));
    await trackServerEvent(db, actor, eventName, properties, { dedupeKey, occurredAt: now });
  } catch { /* Study-plan state remains authoritative when analytics is unavailable. */ }
}

function dailyMinutesBucket(minutes: number): NonNullable<SafeAnalyticsProperties["dailyMinutesBucket"]> {
  return minutes < 20 ? "under_20" : minutes < 40 ? "20_39" : minutes < 60 ? "40_59" : minutes < 90 ? "60_89" : "90_plus";
}

function objectValue(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new StudyPersistenceError("Study plan details must be an object.", 400);
  return value as Record<string, unknown>;
}
function cleanTitle(value: unknown) {
  if (typeof value !== "string" || !value.trim()) throw new StudyPersistenceError("Add a goal name for this study plan.", 400);
  if (value.trim().length > 100) throw new StudyPersistenceError("Goal name must be 100 characters or fewer.", 400);
  return value.trim();
}
function localDate(value: unknown, name: string) {
  if (typeof value !== "string" || !DATE_PATTERN.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00Z`)) || new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) !== value) throw new StudyPersistenceError(`${name} is invalid.`, 400);
  return value;
}
function parseJson<T>(value: string | null, fallback: T): T { try { return value ? JSON.parse(value) as T : fallback; } catch { return fallback; } }
function taskAction(task: Pick<StudyPlanTask, "id" | "type" | "studySetId" | "lectureId" | "chapterId" | "status">) {
  if (task.status === "unavailable") return { actionHref: null, actionLabel: null };
  if (task.type === "flashcard_review" && task.studySetId) return { actionHref: `/review?studySet=${encodeURIComponent(task.studySetId)}&planTask=${encodeURIComponent(task.id)}`, actionLabel: "Start Review" };
  if (task.type === "mistake_review") return { actionHref: `/mistakes?review=1&planTask=${encodeURIComponent(task.id)}`, actionLabel: "Fix Mistakes" };
  if (task.type === "quiz" && task.studySetId) return { actionHref: `/study/${encodeURIComponent(task.studySetId)}?planTask=${encodeURIComponent(task.id)}`, actionLabel: "Take Quiz" };
  if (task.type === "adaptive_practice" && task.studySetId) return { actionHref: `/adaptive?scope=study_set&studySet=${encodeURIComponent(task.studySetId)}&planTask=${encodeURIComponent(task.id)}`, actionLabel: "Practice Now" };
  if ((task.type === "lecture_chapter" || task.type === "ask_buddy") && task.lectureId) return { actionHref: `/lecture/${encodeURIComponent(task.lectureId)}${task.type === "ask_buddy" ? "?tab=tutor" : ""}`, actionLabel: task.type === "ask_buddy" ? "Ask Buddy" : "Open Lecture" };
  if (task.type === "topic_review" && task.studySetId) return { actionHref: `/study/${encodeURIComponent(task.studySetId)}`, actionLabel: "Open Topic" };
  return { actionHref: null, actionLabel: null };
}
function mapTask(row: TaskRow): StudyPlanTask {
  const task = { id: row.id, type: row.task_type, title: row.title, reason: row.reason, estimatedMinutes: Number(row.estimated_minutes), priority: Number(row.priority), status: row.status, studySetId: row.study_set_id, lectureId: row.lecture_id, chapterId: row.chapter_id, topicKey: row.topic_key };
  return { ...task, ...taskAction(task) };
}

export function parseStudyPlanInput(raw: unknown, currentToday?: string) {
  const input = objectValue(raw);
  const mode = input.mode === "ongoing" ? "ongoing" : input.mode === "exam" ? "exam" : null;
  if (!mode) throw new StudyPersistenceError("Choose an exam date or an ongoing plan.", 400);
  const today = localDate(input.today, "Today's date");
  if (currentToday && today !== currentToday) throw new StudyPersistenceError("Refresh the page and try again.", 400);
  const examDate = mode === "exam" ? localDate(input.examDate, "Exam date") : null;
  if (examDate && planDaysBetween(today, examDate) < 0) throw new StudyPersistenceError("Exam date cannot be in the past.", 400);
  const minutes = Number(input.defaultDailyMinutes);
  if (!Number.isInteger(minutes) || minutes < 10 || minutes > 240) throw new StudyPersistenceError("Daily study time must be between 10 and 240 minutes.", 400);
  const availability = normalizeAvailability(minutes, input.weeklyAvailability && typeof input.weeklyAvailability === "object" ? input.weeklyAvailability as Partial<WeeklyAvailability> : null);
  const selected = input.selectedStudySetIds === null || input.selectedStudySetIds === undefined ? null : Array.isArray(input.selectedStudySetIds) ? [...new Set(input.selectedStudySetIds.map((id) => typeof id === "string" && ID_PATTERN.test(id) ? id : "").filter(Boolean))] : null;
  return { title: cleanTitle(input.title), mode, examDate, today, defaultDailyMinutes: minutes, weeklyAvailability: availability, selectedStudySetIds: selected };
}

async function sourcesForUser(db: D1DatabaseLike, userId: string): Promise<StudyPlanSource[]> {
  const rows = await db.prepare("SELECT id, title, source_type FROM study_sets WHERE user_id = ? ORDER BY updated_at DESC").bind(userId).all<{ id: string; title: string; source_type: StudyPlanSource["sourceType"] }>();
  return rows.results.map((row) => ({ id: row.id, title: row.title, sourceType: row.source_type }));
}

async function plannerEvidence(db: D1DatabaseLike, userId: string, selected: string[] | null, now: number) {
  const [insights, content, due, mistakes] = await Promise.all([
    getLearningInsights(db, userId, now),
    db.prepare("SELECT s.id, EXISTS(SELECT 1 FROM quiz_questions q WHERE q.study_set_id = s.id) has_quiz FROM study_sets s WHERE s.user_id = ?").bind(userId).all<{ id: string; has_quiz: number }>(),
    db.prepare(`SELECT s.id study_set_id, s.title, COUNT(*) due_count FROM flashcard_review_states rs INNER JOIN flashcards f ON f.id = rs.flashcard_id INNER JOIN study_sets s ON s.id = f.study_set_id WHERE rs.user_id = ? AND s.user_id = ? AND rs.next_review_at IS NOT NULL AND rs.next_review_at <= ? GROUP BY s.id, s.title`).bind(userId, userId, now).all<{ study_set_id: string; title: string; due_count: number }>(),
    db.prepare(`SELECT COUNT(*) unresolved_count,SUM(CASE WHEN mistake_count>1 THEN 1 ELSE 0 END) repeated_count FROM mistake_records WHERE user_id=? AND status<>'resolved' ${selected?.length ? `AND (study_set_id IS NULL OR study_set_id IN (${selected.map(() => "?").join(",")}))` : ""}`).bind(userId, ...(selected || [])).first<{ unresolved_count: number; repeated_count: number }>(),
  ]);
  const selectedSet = selected ? new Set(selected) : null;
  const hasQuiz = new Map(content.results.map((row) => [row.id, Boolean(row.has_quiz)]));
  const topics: PlannerTopic[] = insights.topics.filter((topic) => !selectedSet || (topic.studySetId ? selectedSet.has(topic.studySetId) : false)).map((topic) => ({ key: topic.key, title: topic.title, status: topic.status, score: topic.score, trend: topic.trend, studySetId: topic.studySetId, lectureId: topic.lectureId, chapterId: topic.chapterId, hasQuiz: topic.studySetId ? hasQuiz.get(topic.studySetId) || false : false }));
  const dueGroups: PlannerDueGroup[] = due.results.filter((row) => !selectedSet || selectedSet.has(row.study_set_id)).map((row) => ({ studySetId: row.study_set_id, title: row.title, dueCount: Number(row.due_count) }));
  return { topics, dueGroups, mistakes: { unresolvedCount: Number(mistakes?.unresolved_count || 0), repeatedCount: Number(mistakes?.repeated_count || 0) }, weakTopicCount: topics.filter((topic) => topic.status === "needs_review" || topic.status === "developing").length, dueCardCount: dueGroups.reduce((sum, group) => sum + group.dueCount, 0) };
}

async function validateSelectedSources(db: D1DatabaseLike, userId: string, selected: string[] | null) {
  if (!selected?.length) return;
  const rows = await db.prepare(`SELECT id FROM study_sets WHERE user_id = ? AND id IN (${selected.map(() => "?").join(",")})`).bind(userId, ...selected).all<{ id: string }>();
  if (rows.results.length !== selected.length) throw new StudyPersistenceError("One or more selected study sources are unavailable.", 404);
}

async function insertDraftDays(db: D1DatabaseLike, userId: string, planId: string, drafts: ReturnType<typeof buildStudyPlanDays>, now: number) {
  const statements = [];
  for (const day of drafts) {
    const dayId = crypto.randomUUID();
    statements.push(db.prepare("INSERT INTO study_plan_days (id, plan_id, user_id, plan_date, available_minutes, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'upcoming', ?, ?)").bind(dayId, planId, userId, day.date, day.availableMinutes, now, now));
    for (const task of day.tasks) statements.push(db.prepare("INSERT INTO study_plan_tasks (id, plan_day_id, plan_id, user_id, task_type, title, reason, estimated_minutes, priority, study_set_id, lecture_id, chapter_id, topic_key, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)").bind(crypto.randomUUID(), dayId, planId, userId, task.type, task.title, task.reason, task.estimatedMinutes, task.priority, task.studySetId, task.lectureId, task.chapterId, task.topicKey, now, now));
  }
  if (statements.length) await db.batch(statements);
}

async function appendDraftTasks(db: D1DatabaseLike, userId: string, planId: string, dayId: string, draft: ReturnType<typeof buildStudyPlanDays>[number], now: number, preserved: TaskRow[]) {
  const preservedKeys = new Set(preserved.map((task) => `${task.task_type}|${task.topic_key || ""}|${task.study_set_id || ""}`));
  const statements = [db.prepare("UPDATE study_plan_days SET available_minutes = ?, updated_at = ? WHERE id = ? AND plan_id = ? AND user_id = ?").bind(draft.availableMinutes, now, dayId, planId, userId)];
  for (const task of draft.tasks) {
    const key = `${task.type}|${task.topicKey || ""}|${task.studySetId || ""}`;
    if (preservedKeys.has(key)) continue;
    statements.push(db.prepare("INSERT INTO study_plan_tasks (id, plan_day_id, plan_id, user_id, task_type, title, reason, estimated_minutes, priority, study_set_id, lecture_id, chapter_id, topic_key, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)").bind(crypto.randomUUID(), dayId, planId, userId, task.type, task.title, task.reason, task.estimatedMinutes, task.priority, task.studySetId, task.lectureId, task.chapterId, task.topicKey, now, now));
  }
  await db.batch(statements);
}

export async function createStudyPlan(db: D1DatabaseLike, userId: string, raw: unknown, now = Date.now()) {
  const input = parseStudyPlanInput(raw);
  await validateSelectedSources(db, userId, input.selectedStudySetIds);
  const evidence = await plannerEvidence(db, userId, input.selectedStudySetIds, now);
  if (!evidence.topics.length && !evidence.dueGroups.length && !evidence.mistakes.unresolvedCount) throw new StudyPersistenceError("Add at least one saved study set before creating a plan.", 400);
  const planId = crypto.randomUUID();
  const drafts = buildStudyPlanDays({ today: input.today, examDate: input.examDate, defaultDailyMinutes: input.defaultDailyMinutes, availability: input.weeklyAvailability, topics: evidence.topics, dueGroups: evidence.dueGroups, mistakes: evidence.mistakes });
  await db.batch([
    db.prepare("UPDATE study_plans SET status = 'archived', updated_at = ? WHERE user_id = ? AND status = 'active'").bind(now, userId),
    db.prepare("INSERT INTO study_plans (id, user_id, title, mode, exam_date, status, default_daily_minutes, weekly_availability_json, selected_study_set_ids_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?)").bind(planId, userId, input.title, input.mode, input.examDate, input.defaultDailyMinutes, JSON.stringify(input.weeklyAvailability), input.selectedStudySetIds ? JSON.stringify(input.selectedStudySetIds) : null, now, now),
  ]);
  await insertDraftDays(db, userId, planId, drafts, now);
  await safePlanAnalytics(db, userId, "study_plan_created", { feature: "study_plan", dailyMinutesBucket: dailyMinutesBucket(input.defaultDailyMinutes) }, `study-plan:${planId}:created`, now);
  return { planId, replacedExisting: true };
}

export async function updateStudyPlan(db: D1DatabaseLike, userId: string, raw: unknown, now = Date.now()) {
  const input = parseStudyPlanInput(raw);
  const plan = await activePlan(db, userId);
  if (!plan) throw new StudyPersistenceError("Study plan not found.", 404);
  await validateSelectedSources(db, userId, input.selectedStudySetIds);
  await db.prepare("UPDATE study_plans SET title = ?, mode = ?, exam_date = ?, default_daily_minutes = ?, weekly_availability_json = ?, selected_study_set_ids_json = ?, updated_at = ? WHERE id = ? AND user_id = ? AND status = 'active'")
    .bind(input.title, input.mode, input.examDate, input.defaultDailyMinutes, JSON.stringify(input.weeklyAvailability), input.selectedStudySetIds ? JSON.stringify(input.selectedStudySetIds) : null, now, plan.id, userId).run();
  await rebalanceStudyPlan(db, userId, input.today, now);
  return { planId: plan.id, updated: true };
}

async function activePlan(db: D1DatabaseLike, userId: string) {
  return db.prepare("SELECT * FROM study_plans WHERE user_id = ? AND status = 'active' ORDER BY updated_at DESC LIMIT 1").bind(userId).first<PlanRow>();
}

export async function getStudyPlan(db: D1DatabaseLike, userId: string, today: string, now = Date.now()): Promise<StudyPlanData> {
  localDate(today, "Today's date");
  const [plan, sources] = await Promise.all([activePlan(db, userId), sourcesForUser(db, userId)]);
  if (!plan) return { plan: null, today, daysUntilExam: null, days: [], sources, summary: { completedTasks: 0, totalTasks: 0, completedMinutes: 0, plannedMinutes: 0, weakTopicCount: 0, dueCardCount: 0 } };
  await db.prepare("UPDATE study_plan_days SET status = 'missed', updated_at = ? WHERE plan_id = ? AND user_id = ? AND plan_date < ? AND status IN ('upcoming','in_progress')").bind(now, plan.id, userId, today).run();
  const [dayRows, taskRows, evidence] = await Promise.all([
    db.prepare("SELECT * FROM study_plan_days WHERE plan_id = ? AND user_id = ? ORDER BY plan_date ASC").bind(plan.id, userId).all<DayRow>(),
    db.prepare("SELECT * FROM study_plan_tasks WHERE plan_id = ? AND user_id = ? ORDER BY priority DESC, created_at ASC").bind(plan.id, userId).all<TaskRow>(),
    plannerEvidence(db, userId, parseJson<string[] | null>(plan.selected_study_set_ids_json, null), now),
  ]);
  const tasksByDay = new Map<string, StudyPlanTask[]>();
  for (const row of taskRows.results) { const list = tasksByDay.get(row.plan_day_id) || []; list.push(mapTask(row)); tasksByDay.set(row.plan_day_id, list); }
  const days: StudyPlanDay[] = dayRows.results.map((row) => { const tasks = tasksByDay.get(row.id) || []; return { id: row.id, date: row.plan_date, availableMinutes: Number(row.available_minutes), status: row.status, tasks, completedMinutes: tasks.filter((task) => task.status === "completed").reduce((sum, task) => sum + task.estimatedMinutes, 0) }; });
  const allTasks = days.flatMap((day) => day.tasks);
  return { plan: { id: plan.id, title: plan.title, mode: plan.mode, examDate: plan.exam_date, status: plan.status, defaultDailyMinutes: Number(plan.default_daily_minutes), weeklyAvailability: parseJson(plan.weekly_availability_json, normalizeAvailability(plan.default_daily_minutes)), selectedStudySetIds: parseJson<string[] | null>(plan.selected_study_set_ids_json, null), createdAt: new Date(plan.created_at).toISOString(), updatedAt: new Date(plan.updated_at).toISOString() }, today, daysUntilExam: plan.exam_date ? Math.max(0, planDaysBetween(today, plan.exam_date)) : null, days, sources, summary: { completedTasks: allTasks.filter((task) => task.status === "completed").length, totalTasks: allTasks.filter((task) => task.status !== "unavailable").length, completedMinutes: allTasks.filter((task) => task.status === "completed").reduce((sum, task) => sum + task.estimatedMinutes, 0), plannedMinutes: allTasks.filter((task) => task.status !== "unavailable").reduce((sum, task) => sum + task.estimatedMinutes, 0), weakTopicCount: evidence.weakTopicCount, dueCardCount: evidence.dueCardCount } };
}

export async function updateStudyPlanTask(db: D1DatabaseLike, userId: string, taskId: string, raw: unknown, now = Date.now()) {
  if (!ID_PATTERN.test(taskId)) throw new StudyPersistenceError("Study plan task not found.", 404);
  const input = objectValue(raw); const status = input.status;
  if (status !== "completed" && status !== "skipped" && status !== "pending") throw new StudyPersistenceError("Task status is invalid.", 400);
  const task = await db.prepare("SELECT id, plan_day_id FROM study_plan_tasks WHERE id = ? AND user_id = ? AND plan_id IN (SELECT id FROM study_plans WHERE user_id = ? AND status = 'active') LIMIT 1").bind(taskId, userId, userId).first<{ id: string; plan_day_id: string }>();
  if (!task) throw new StudyPersistenceError("Study plan task not found.", 404);
  await db.prepare("UPDATE study_plan_tasks SET status = ?, completed_at = ?, updated_at = ? WHERE id = ? AND user_id = ?").bind(status, status === "completed" ? now : null, now, taskId, userId).run();
  const remaining = await db.prepare("SELECT COUNT(*) count FROM study_plan_tasks WHERE plan_day_id = ? AND user_id = ? AND status = 'pending'").bind(task.plan_day_id, userId).first<{ count: number }>();
  await db.prepare("UPDATE study_plan_days SET status = ?, updated_at = ? WHERE id = ? AND user_id = ?").bind(Number(remaining?.count || 0) === 0 ? "completed" : "in_progress", now, task.plan_day_id, userId).run();
  if (status === "completed") await safePlanAnalytics(db, userId, "study_plan_task_completed", { feature: "study_plan" }, `study-plan-task:${taskId}:completed`, now);
  return { taskId, status };
}

export async function completeStudyPlanTaskForActivity(db: D1DatabaseLike, userId: string, taskId: unknown, expectedType: "flashcard_review" | "quiz" | "adaptive_practice", studySetId: string, now = Date.now()) {
  if (typeof taskId !== "string" || !ID_PATTERN.test(taskId)) return false;
  const task = await db.prepare("SELECT id FROM study_plan_tasks WHERE id = ? AND user_id = ? AND task_type = ? AND study_set_id = ? AND status = 'pending' AND plan_id IN (SELECT id FROM study_plans WHERE user_id = ? AND status = 'active') LIMIT 1").bind(taskId, userId, expectedType, studySetId, userId).first<{ id: string }>();
  if (!task) return false;
  await updateStudyPlanTask(db, userId, task.id, { status: "completed" }, now);
  return true;
}

export async function completeStudyPlanTaskByType(db: D1DatabaseLike, userId: string, taskId: unknown, expectedType: "mistake_review", now = Date.now()) {
  if (typeof taskId !== "string" || !ID_PATTERN.test(taskId)) return false;
  const task = await db.prepare("SELECT id FROM study_plan_tasks WHERE id=? AND user_id=? AND task_type=? AND status='pending' AND plan_id IN (SELECT id FROM study_plans WHERE user_id=? AND status='active') LIMIT 1").bind(taskId, userId, expectedType, userId).first<{ id: string }>();
  if (!task) return false;
  await updateStudyPlanTask(db, userId, task.id, { status: "completed" }, now);
  return true;
}

export async function archiveStudyPlan(db: D1DatabaseLike, userId: string, planId: string, now = Date.now()) {
  if (!ID_PATTERN.test(planId)) throw new StudyPersistenceError("Study plan not found.", 404);
  const result = await db.prepare("UPDATE study_plans SET status = 'archived', updated_at = ? WHERE id = ? AND user_id = ? AND status = 'active'").bind(now, planId, userId).run() as { meta?: { changes?: number } };
  if (result.meta?.changes === 0) throw new StudyPersistenceError("Study plan not found.", 404);
}

export async function completeStudyPlan(db: D1DatabaseLike, userId: string, planId: string, now = Date.now()) {
  if (!ID_PATTERN.test(planId)) throw new StudyPersistenceError("Study plan not found.", 404);
  const result = await db.prepare("UPDATE study_plans SET status = 'completed', updated_at = ? WHERE id = ? AND user_id = ? AND status = 'active'").bind(now, planId, userId).run() as { meta?: { changes?: number } };
  if (result.meta?.changes === 0) throw new StudyPersistenceError("Study plan not found.", 404);
  return { planId, status: "completed" as const };
}

export async function rebalanceStudyPlan(db: D1DatabaseLike, userId: string, today: string, now = Date.now()) {
  localDate(today, "Today's date");
  const plan = await activePlan(db, userId); if (!plan) throw new StudyPersistenceError("Create a study plan first.", 404);
  const selected = parseJson<string[] | null>(plan.selected_study_set_ids_json, null);
  const evidence = await plannerEvidence(db, userId, selected, now);
  const tomorrow = new Date(`${today}T00:00:00Z`); tomorrow.setUTCDate(tomorrow.getUTCDate() + 1); const start = tomorrow.toISOString().slice(0, 10);
  if (plan.exam_date && planDaysBetween(start, plan.exam_date) < 0) return { planId: plan.id, rebalanced: false };
  const drafts = buildStudyPlanDays({ today: start, examDate: plan.exam_date, defaultDailyMinutes: plan.default_daily_minutes, availability: parseJson(plan.weekly_availability_json, normalizeAvailability(plan.default_daily_minutes)), topics: evidence.topics, dueGroups: evidence.dueGroups, mistakes: evidence.mistakes });
  await db.batch([
    db.prepare("DELETE FROM study_plan_tasks WHERE plan_id = ? AND user_id = ? AND status = 'pending' AND plan_day_id IN (SELECT id FROM study_plan_days WHERE plan_id = ? AND user_id = ? AND plan_date > ?)").bind(plan.id, userId, plan.id, userId, today),
    db.prepare("DELETE FROM study_plan_days WHERE plan_id = ? AND user_id = ? AND plan_date > ? AND NOT EXISTS (SELECT 1 FROM study_plan_tasks t WHERE t.plan_day_id = study_plan_days.id)").bind(plan.id, userId, today),
    db.prepare("UPDATE study_plans SET updated_at = ? WHERE id = ? AND user_id = ?").bind(now, plan.id, userId),
  ]);
  const existing = await db.prepare("SELECT id, plan_date FROM study_plan_days WHERE plan_id = ? AND user_id = ? AND plan_date > ?").bind(plan.id, userId, today).all<{ id: string; plan_date: string }>();
  const existingByDate = new Map(existing.results.map((row) => [row.plan_date, row.id]));
  await insertDraftDays(db, userId, plan.id, drafts.filter((day) => !existingByDate.has(day.date)), now);
  for (const draft of drafts) {
    const dayId = existingByDate.get(draft.date); if (!dayId) continue;
    const preserved = await db.prepare("SELECT * FROM study_plan_tasks WHERE plan_day_id = ? AND plan_id = ? AND user_id = ? AND status IN ('completed','skipped','unavailable')").bind(dayId, plan.id, userId).all<TaskRow>();
    await appendDraftTasks(db, userId, plan.id, dayId, draft, now, preserved.results);
  }
  await safePlanAnalytics(db, userId, "study_plan_rebalanced", { feature: "study_plan" }, `study-plan:${plan.id}:rebalanced:${now}`, now);
  return { planId: plan.id, rebalanced: true };
}

export async function getTodayStudyPlanSummary(db: D1DatabaseLike, userId: string, today: string): Promise<StudyPlanTodaySummary | null> {
  localDate(today, "Today's date");
  const plan = await activePlan(db, userId); if (!plan) return null;
  const [rows, staleDays] = await Promise.all([
    db.prepare("SELECT t.* FROM study_plan_tasks t INNER JOIN study_plan_days d ON d.id = t.plan_day_id WHERE t.plan_id = ? AND t.user_id = ? AND d.plan_date = ? ORDER BY t.priority DESC, t.created_at ASC").bind(plan.id, userId, today).all<TaskRow>(),
    db.prepare("SELECT COUNT(*) count FROM study_plan_days WHERE plan_id=? AND user_id=? AND plan_date<? AND status IN ('upcoming','in_progress','missed')").bind(plan.id, userId, today).first<{ count: number }>(),
  ]);
  const tasks = rows.results.map(mapTask); const available = tasks.filter((task) => task.status !== "unavailable" && task.status !== "skipped");
  const next = tasks.find((task) => task.status === "pending") || null;
  const examDistance = plan.exam_date ? planDaysBetween(today, plan.exam_date) : null;
  return {
    planId: plan.id,
    title: plan.title,
    mode: plan.mode,
    examDate: plan.exam_date,
    daysUntilExam: examDistance === null ? null : Math.max(0, examDistance),
    examPassed: examDistance !== null && examDistance < 0,
    needsRebalance: Number(staleDays?.count || 0) > 0,
    completedTasks: available.filter((task) => task.status === "completed").length,
    totalTasks: available.length,
    plannedMinutes: available.reduce((sum, task) => sum + task.estimatedMinutes, 0),
    nextTask: next ? { id: next.id, title: next.title, type: next.type, estimatedMinutes: next.estimatedMinutes, actionHref: next.actionHref, actionLabel: next.actionLabel } : null,
    tasks: available.slice(0, 6).map((task) => ({ id: task.id, title: task.title, type: task.type, status: task.status, estimatedMinutes: task.estimatedMinutes, actionHref: task.actionHref })),
  };
}
