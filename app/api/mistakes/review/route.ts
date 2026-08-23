import { authenticatedPersistenceContext, persistenceErrorResponse } from "../../../services/persistenceRoute";
import { getSmartMistakeReview } from "../../../services/mistakePersistence";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try { const { db, user } = await authenticatedPersistenceContext(); return Response.json(await getSmartMistakeReview(db, user.userId, Number(new URL(request.url).searchParams.get("count") || 10))); }
  catch (error) { return persistenceErrorResponse(error, "We couldn't start Smart Review."); }
}

