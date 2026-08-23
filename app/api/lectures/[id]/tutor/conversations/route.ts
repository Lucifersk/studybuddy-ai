import type { LectureTutorScope } from "../../../../../services/lectureTutorTypes.ts";
import { createLectureConversation } from "../../../../../services/lectureTutorPersistence.ts";
import { StudyPersistenceError } from "../../../../../services/studyPersistence.ts";
import { authenticatedPersistenceContext, persistenceErrorResponse, readJsonBody } from "../../../../../services/persistenceRoute.ts";

export const runtime = "edge";
export const dynamic = "force-dynamic";
type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: Request, routeContext: RouteContext) {
  try {
    const [{ db, user }, { id }, body] = await Promise.all([authenticatedPersistenceContext(), routeContext.params, readJsonBody(request)]);
    if (!body || typeof body !== "object" || Array.isArray(body) || "userId" in body) throw new StudyPersistenceError("Conversation request is invalid.", 400);
    const input = body as Record<string, unknown>;
    const scope: LectureTutorScope = input.scope === "chapter" ? "chapter" : "lecture";
    const chapterId = scope === "chapter" && typeof input.chapterId === "string" ? input.chapterId : null;
    return Response.json(await createLectureConversation(db, user.userId, id, scope, chapterId), { status: 201 });
  } catch (error) { return persistenceErrorResponse(error, "We couldn't start a new tutor chat."); }
}
