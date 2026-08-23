import { ensureLectureTutorIndex } from "../../../../../services/lectureTutorPersistence.ts";
import { authenticatedPersistenceContext, persistenceErrorResponse } from "../../../../../services/persistenceRoute.ts";

export const runtime = "edge";
export const dynamic = "force-dynamic";
type RouteContext = { params: Promise<{ id: string }> };

export async function POST(_request: Request, routeContext: RouteContext) {
  try {
    const [{ db, user }, { id }] = await Promise.all([authenticatedPersistenceContext(), routeContext.params]);
    return Response.json({ index: await ensureLectureTutorIndex(db, user.userId, id) });
  } catch (error) { return persistenceErrorResponse(error, "We couldn't update Ask Buddy for this transcript."); }
}
