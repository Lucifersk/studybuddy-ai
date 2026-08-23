import { saveLectureChapterStudyContent } from "../../../../../../services/studyPersistence.ts";
import { authenticatedPersistenceContext, persistenceErrorResponse, readJsonBody } from "../../../../../../services/persistenceRoute.ts";

export const runtime = "edge";
export const dynamic = "force-dynamic";
type RouteContext = { params: Promise<{ id: string; chapterId: string }> };

export async function PUT(request: Request, context: RouteContext) {
  try {
    const [{ db, user }, { id, chapterId }, body] = await Promise.all([authenticatedPersistenceContext(), context.params, readJsonBody(request)]);
    return Response.json(await saveLectureChapterStudyContent(db, user.userId, id, chapterId, body));
  } catch (error) { return persistenceErrorResponse(error, "We couldn't save this chapter study material."); }
}
