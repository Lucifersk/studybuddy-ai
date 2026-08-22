import { authenticatedPersistenceContext, persistenceErrorResponse, readJsonBody } from "../../../services/persistenceRoute";
import { deleteStudySet, getStudySet, renameStudySet } from "../../../services/studyPersistence";

export const runtime = "edge";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: RouteContext) {
  try {
    const [{ db, user }, { id }] = await Promise.all([authenticatedPersistenceContext(), context.params]);
    return Response.json(await getStudySet(db, user.userId, id));
  } catch (error) {
    return persistenceErrorResponse(error, "We couldn't load this study set.");
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const [{ db, user }, { id }, body] = await Promise.all([
      authenticatedPersistenceContext(),
      context.params,
      readJsonBody(request),
    ]);
    return Response.json(await renameStudySet(db, user.userId, id, body));
  } catch (error) {
    return persistenceErrorResponse(error, "We couldn't update this study set.");
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const [{ db, user }, { id }] = await Promise.all([authenticatedPersistenceContext(), context.params]);
    await deleteStudySet(db, user.userId, id);
    return new Response(null, { status: 204 });
  } catch (error) {
    return persistenceErrorResponse(error, "We couldn't delete this study set.");
  }
}
