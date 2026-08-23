import { saveLectureNotes } from "../../../../services/lecturePersistence";
import { authenticatedPersistenceContext, persistenceErrorResponse, readJsonBody } from "../../../../services/persistenceRoute";

export const runtime = "edge";
export const dynamic = "force-dynamic";
type RouteContext = { params: Promise<{ id: string }> };

export async function PUT(request: Request, context: RouteContext) {
  try {
    const [{ db, user }, { id }, body] = await Promise.all([authenticatedPersistenceContext(), context.params, readJsonBody(request)]);
    return Response.json(await saveLectureNotes(db, user.userId, id, body));
  } catch (error) { return persistenceErrorResponse(error, "We couldn't save these lecture notes."); }
}
