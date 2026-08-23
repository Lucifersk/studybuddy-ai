import { renameLectureChapter } from "../../../../../services/lecturePersistence.ts";
import { authenticatedPersistenceContext, persistenceErrorResponse, readJsonBody } from "../../../../../services/persistenceRoute.ts";

export const runtime = "edge";
export const dynamic = "force-dynamic";
type RouteContext = { params: Promise<{ id: string; chapterId: string }> };

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const [{ db, user }, { id, chapterId }, body] = await Promise.all([authenticatedPersistenceContext(), context.params, readJsonBody(request)]);
    return Response.json(await renameLectureChapter(db, user.userId, id, chapterId, body));
  } catch (error) { return persistenceErrorResponse(error, "We couldn't rename this chapter."); }
}
