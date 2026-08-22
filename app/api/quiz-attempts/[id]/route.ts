import { authenticatedPersistenceContext, persistenceErrorResponse } from "../../../services/persistenceRoute";
import { getQuizAttemptDetails } from "../../../services/studyPersistence";

export const runtime = "edge";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: RouteContext) {
  try {
    const [{ db, user }, { id }] = await Promise.all([authenticatedPersistenceContext(), context.params]);
    return Response.json(await getQuizAttemptDetails(db, user.userId, id));
  } catch (error) {
    return persistenceErrorResponse(error, "We couldn't load this quiz attempt.");
  }
}
