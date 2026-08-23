import { deleteLectureConversation, getLectureConversation } from "../../../../../../services/lectureTutorPersistence.ts";
import { authenticatedPersistenceContext, persistenceErrorResponse } from "../../../../../../services/persistenceRoute.ts";

export const runtime = "edge";
export const dynamic = "force-dynamic";
type RouteContext = { params: Promise<{ id: string; conversationId: string }> };

export async function GET(_request: Request, routeContext: RouteContext) {
  try {
    const [{ db, user }, { id, conversationId }] = await Promise.all([authenticatedPersistenceContext(), routeContext.params]);
    return Response.json(await getLectureConversation(db, user.userId, id, conversationId));
  } catch (error) { return persistenceErrorResponse(error, "We couldn't load this tutor conversation."); }
}

export async function DELETE(_request: Request, routeContext: RouteContext) {
  try {
    const [{ db, user }, { id, conversationId }] = await Promise.all([authenticatedPersistenceContext(), routeContext.params]);
    await deleteLectureConversation(db, user.userId, id, conversationId);
    return new Response(null, { status: 204 });
  } catch (error) { return persistenceErrorResponse(error, "We couldn't delete this tutor conversation."); }
}
