import { authenticatedPersistenceContext, persistenceErrorResponse } from "../../services/persistenceRoute";
import { getDashboardSummary } from "../../services/studyPersistence";
import { getDashboardLectures } from "../../services/lecturePersistence";
import { getLearningInsightsSummary } from "../../services/learningAnalytics";
import { getTodayStudyPlanSummary } from "../../services/studyPlanPersistence";
import { getMistakeDashboardSummary } from "../../services/mistakePersistence";
import { actorForUser, resolveAuthenticatedPlan } from "../../services/usagePersistence";
import { getPlanOverview } from "../../services/planPersistence";
import { getRetentionDashboard, retentionLocalDate } from "../../services/retentionPersistence";
import { syncInAppReminder } from "../../services/notificationPersistence";
import { attachReferralFromRequest, qualifyReferralAfterFirstValue } from "../../services/referralPersistence.ts";
import { REFERRAL_COOKIE } from "../../utils/referralConfig.ts";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { db, user } = await authenticatedPersistenceContext();
    const now = Date.now();
    const attribution = await attachReferralFromRequest(db, user, request, now);
    await qualifyReferralAfterFirstValue(db, user.userId, now);
    const timezoneOffset = Number(new URL(request.url).searchParams.get("timezoneOffset") ?? 0);
    const today = retentionLocalDate(now, timezoneOffset);
    const [data, lectures, learningInsights, todayPlan, mistakes, planType] = await Promise.all([
      getDashboardSummary(db, user.userId, 100, 5, timezoneOffset),
      getDashboardLectures(db, user.userId, 100),
      getLearningInsightsSummary(db, user.userId, now),
      getTodayStudyPlanSummary(db, user.userId, today),
      getMistakeDashboardSummary(db, user.userId, now),
      resolveAuthenticatedPlan(db, user.userId, now),
    ]);
    const planOverview = await getPlanOverview(db, actorForUser(user.userId, planType), now);
    const merged = { ...data, lectures, learningInsights, todayPlan, mistakes, planOverview, progress: { ...data.progress, totalLectures: lectures.length } };
    const retention = await getRetentionDashboard(db, user.userId, { dashboard: merged, lectures, learningInsights, todayPlan, mistakes, planOverview }, timezoneOffset, now);
    const notification = await syncInAppReminder(db, user, retention, now);
    const response = Response.json({ ...merged, retention, notification });
    if (attribution.clearCookie) response.headers.append("Set-Cookie", `${REFERRAL_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${new URL(request.url).protocol === "https:" ? "; Secure" : ""}`);
    return response;
  } catch (error) {
    return persistenceErrorResponse(error, "We couldn't load your dashboard.");
  }
}
