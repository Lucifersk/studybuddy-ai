import { authenticatedPersistenceContext, persistenceErrorResponse, readJsonBody } from "../../services/persistenceRoute";
import { saveQuizAttempt } from "../../services/studyPersistence";
import { completeStudyPlanTaskForActivity } from "../../services/studyPlanPersistence";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const [{ db, user }, body] = await Promise.all([
      authenticatedPersistenceContext(),
      readJsonBody(request),
    ]);
    const saved = await saveQuizAttempt(db, user.userId, body);
    if (body && typeof body === "object") {
      const input = body as { planTaskId?: unknown; studySetId?: unknown };
      if (typeof input.studySetId === "string") await completeStudyPlanTaskForActivity(db, user.userId, input.planTaskId, "quiz", input.studySetId);
    }
    return Response.json(saved, { status: saved.duplicate ? 200 : 201 });
  } catch (error) {
    return persistenceErrorResponse(error, "Your result is available, but we couldn't save this attempt.");
  }
}
