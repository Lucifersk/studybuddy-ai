import { authenticatedPersistenceContext, persistenceErrorResponse } from "../../services/persistenceRoute";
import { getDashboardSummary } from "../../services/studyPersistence";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { db, user } = await authenticatedPersistenceContext();
    return Response.json(await getDashboardSummary(db, user.userId, 100, 5));
  } catch (error) {
    return persistenceErrorResponse(error, "We couldn't load your dashboard.");
  }
}
