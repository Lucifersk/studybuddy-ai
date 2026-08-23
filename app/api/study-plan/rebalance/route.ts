import { authenticatedPersistenceContext, persistenceErrorResponse, readJsonBody } from "../../../services/persistenceRoute";
import { rebalanceStudyPlan } from "../../../services/studyPlanPersistence";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const [{ db, user }, body] = await Promise.all([authenticatedPersistenceContext(), readJsonBody(request)]);
    const input = body && typeof body === "object" ? body as { today?: unknown } : {};
    return Response.json(await rebalanceStudyPlan(db, user.userId, typeof input.today === "string" ? input.today : ""));
  } catch (error) { return persistenceErrorResponse(error, "We couldn't rebalance your study plan."); }
}
