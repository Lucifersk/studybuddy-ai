import { authenticatedPersistenceContext, persistenceErrorResponse, readJsonBody } from "../../../../services/persistenceRoute";
import { createPublicShare, getPublicShareStatus, revokePublicShare } from "../../../../services/publicSharePersistence";

export const runtime = "edge";
export const dynamic = "force-dynamic";
type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: RouteContext) {
  try { const [{ db, user }, { id }] = await Promise.all([authenticatedPersistenceContext(), context.params]); return Response.json(await getPublicShareStatus(db, user.userId, id)); }
  catch (error) { return persistenceErrorResponse(error, "We couldn't load sharing settings."); }
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const [{ db, user }, { id }, body] = await Promise.all([authenticatedPersistenceContext(), context.params, readJsonBody(request)]);
    const confirmed = Boolean(body && typeof body === "object" && !Array.isArray(body) && (body as { confirmPublic?: unknown }).confirmPublic === true);
    return Response.json(await createPublicShare(db, user.userId, id, confirmed));
  } catch (error) { return persistenceErrorResponse(error, "We couldn't create the public link."); }
}

export async function DELETE(_request: Request, context: RouteContext) {
  try { const [{ db, user }, { id }] = await Promise.all([authenticatedPersistenceContext(), context.params]); await revokePublicShare(db, user.userId, id); return new Response(null, { status: 204 }); }
  catch (error) { return persistenceErrorResponse(error, "We couldn't turn off the public link."); }
}

