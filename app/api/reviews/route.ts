import { authenticatedPersistenceContext, persistenceErrorResponse, readJsonBody } from "../../services/persistenceRoute";
import { getReviewSession, saveFlashcardReview } from "../../services/studyPersistence";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { db, user } = await authenticatedPersistenceContext();
    const url = new URL(request.url);
    const studySetId = url.searchParams.get("studySetId");
    const timezoneOffset = Number(url.searchParams.get("timezoneOffset") ?? 0);
    const sessionLimit = Number(url.searchParams.get("limit") ?? 50);
    return Response.json(await getReviewSession(db, user.userId, studySetId, timezoneOffset, Date.now(), sessionLimit));
  } catch (error) {
    return persistenceErrorResponse(error, "We couldn't load your review cards.");
  }
}

export async function POST(request: Request) {
  try {
    const [{ db, user }, body] = await Promise.all([
      authenticatedPersistenceContext(),
      readJsonBody(request),
    ]);
    return Response.json(await saveFlashcardReview(db, user.userId, body));
  } catch (error) {
    return persistenceErrorResponse(error, "We couldn't save this review.");
  }
}
