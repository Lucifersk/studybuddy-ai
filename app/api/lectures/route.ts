import { saveLecture } from "../../services/lecturePersistence";
import { authenticatedPersistenceContext, persistenceErrorResponse, readJsonBody } from "../../services/persistenceRoute";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const [{ db, user }, body] = await Promise.all([authenticatedPersistenceContext(), readJsonBody(request)]);
    const saved = await saveLecture(db, user.userId, body);
    return Response.json(saved, { status: saved.duplicate ? 200 : 201 });
  } catch (error) {
    return persistenceErrorResponse(error, "We couldn't save this lecture transcript.");
  }
}
