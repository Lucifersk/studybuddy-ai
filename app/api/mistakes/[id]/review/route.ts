import { authenticatedPersistenceContext, persistenceErrorResponse, readJsonBody } from "../../../../services/persistenceRoute";
import { saveMistakeReview } from "../../../../services/mistakePersistence";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try { const { db, user } = await authenticatedPersistenceContext(); const { id } = await context.params; return Response.json(await saveMistakeReview(db, user.userId, id, await readJsonBody(request))); }
  catch (error) { return persistenceErrorResponse(error, "We couldn't save this review."); }
}

