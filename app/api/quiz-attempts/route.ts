import { authenticatedPersistenceContext, persistenceErrorResponse, readJsonBody } from "../../services/persistenceRoute";
import { saveQuizAttempt } from "../../services/studyPersistence";
import { completeStudyPlanTaskForActivity } from "../../services/studyPlanPersistence";
import { trackServerEvent } from "../../services/productAnalyticsPersistence.ts";
import { questionCountBucket, scoreBucket } from "../../services/productAnalyticsSchema.ts";
import { actorForUser, resolveAuthenticatedPlan } from "../../services/usagePersistence.ts";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const [{ db, user }, body] = await Promise.all([
      authenticatedPersistenceContext(),
      readJsonBody(request),
    ]);
    const saved = await saveQuizAttempt(db, user.userId, body);
    const actor = actorForUser(user.userId, await resolveAuthenticatedPlan(db, user.userId));
    await trackServerEvent(db, actor, "quiz_completed", { studyType: "quiz", questionCountBucket: questionCountBucket(saved.totalQuestions), scoreBucket: scoreBucket(saved.percentage) }, { dedupeKey: `quiz-attempt:${saved.attemptId}:completed`, occurredAt: saved.completedAt });
    if (body && typeof body === "object") {
      const input = body as { planTaskId?: unknown; studySetId?: unknown };
      if (typeof input.studySetId === "string") await completeStudyPlanTaskForActivity(db, user.userId, input.planTaskId, "quiz", input.studySetId);
    }
    return Response.json(saved, { status: saved.duplicate ? 200 : 201 });
  } catch (error) {
    return persistenceErrorResponse(error, "Your result is available, but we couldn't save this attempt.");
  }
}
