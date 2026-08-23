import { authenticatedPersistenceContext, persistenceErrorResponse } from "../../services/persistenceRoute";
import { getDashboardSummary } from "../../services/studyPersistence";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { db, user } = await authenticatedPersistenceContext();
    const timezoneOffset = Number(new URL(request.url).searchParams.get("timezoneOffset") ?? 0);
    return Response.json(await getDashboardSummary(db, user.userId, 100, 5, timezoneOffset));
  } catch (error) {
    return persistenceErrorResponse(error, "We couldn't load your dashboard.");
  }
}
