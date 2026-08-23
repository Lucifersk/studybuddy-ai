import { saveLectureStudyContent } from "../../../../services/studyPersistence";
import { authenticatedPersistenceContext, persistenceErrorResponse, readJsonBody } from "../../../../services/persistenceRoute";

export const runtime = "edge";
export const dynamic = "force-dynamic";
type RouteContext = { params: Promise<{ id: string }> };

export async function PUT(request: Request, context: RouteContext) {
  try {
    const [{ db, user }, { id }, body] = await Promise.all([authenticatedPersistenceContext(), context.params, readJsonBody(request)]);
    return Response.json(await saveLectureStudyContent(db, user.userId, id, body));
  } catch (error) { return persistenceErrorResponse(error, "We couldn't save this lecture study material."); }
}
