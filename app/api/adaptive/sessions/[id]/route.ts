import { getAdaptiveSession } from "../../../../services/adaptivePracticePersistence.ts";
import { authenticatedPersistenceContext, persistenceErrorResponse } from "../../../../services/persistenceRoute.ts";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const [{ db, user }, { id }] = await Promise.all([authenticatedPersistenceContext(), context.params]);
    return Response.json(await getAdaptiveSession(db, user.userId, id));
  } catch (error) { return persistenceErrorResponse(error, "We couldn't load this adaptive practice session."); }
}
