import { authenticatedPersistenceContext, persistenceErrorResponse, readJsonBody } from "../../../services/persistenceRoute";
import { completeStudyPlan } from "../../../services/studyPlanPersistence";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export async function PATCH(request: Request) {
  try {
    const [{ db, user }, body] = await Promise.all([authenticatedPersistenceContext(), readJsonBody(request)]);
    const input = body && typeof body === "object" ? body as { id?: unknown; status?: unknown } : {};
    if (typeof input.id !== "string" || input.status !== "completed") return Response.json({ error: "Study plan status is invalid." }, { status: 400 });
    return Response.json(await completeStudyPlan(db, user.userId, input.id));
  } catch (error) { return persistenceErrorResponse(error, "We couldn't complete your study plan."); }
}
