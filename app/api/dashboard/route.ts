import { authenticatedPersistenceContext, persistenceErrorResponse } from "../../services/persistenceRoute";
import { getDashboardSummary } from "../../services/studyPersistence";
import { getDashboardLectures } from "../../services/lecturePersistence";
import { getLearningInsightsSummary } from "../../services/learningAnalytics";
import { getTodayStudyPlanSummary } from "../../services/studyPlanPersistence";
import { getMistakeDashboardSummary } from "../../services/mistakePersistence";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { db, user } = await authenticatedPersistenceContext();
    const timezoneOffset = Number(new URL(request.url).searchParams.get("timezoneOffset") ?? 0);
    const today = new Date(Date.now() - timezoneOffset * 60_000).toISOString().slice(0, 10);
    const [data, lectures, learningInsights, todayPlan, mistakes] = await Promise.all([
      getDashboardSummary(db, user.userId, 100, 5, timezoneOffset),
      getDashboardLectures(db, user.userId, 100),
      getLearningInsightsSummary(db, user.userId),
      getTodayStudyPlanSummary(db, user.userId, today),
      getMistakeDashboardSummary(db, user.userId),
    ]);
    return Response.json({ ...data, lectures, learningInsights, todayPlan, mistakes, progress: { ...data.progress, totalLectures: lectures.length } });
  } catch (error) {
    return persistenceErrorResponse(error, "We couldn't load your dashboard.");
  }
}
