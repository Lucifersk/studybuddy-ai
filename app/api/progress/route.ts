import { authenticatedPersistenceContext, persistenceErrorResponse } from "../../services/persistenceRoute";
import { getLearningInsights } from "../../services/learningAnalytics";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { db, user } = await authenticatedPersistenceContext();
    return Response.json(await getLearningInsights(db, user.userId));
  } catch (error) {
    return persistenceErrorResponse(error, "We couldn't load your learning insights.");
  }
}
