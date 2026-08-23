import { authenticatedPersistenceContext, persistenceErrorResponse, readJsonBody } from "../../services/persistenceRoute";
import { saveStudySet, StudyPersistenceError } from "../../services/studyPersistence";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const [{ db, user }, body] = await Promise.all([
      authenticatedPersistenceContext(),
      readJsonBody(request),
    ]);
    if (body && typeof body === "object" && !Array.isArray(body) && (body as { sourceType?: unknown }).sourceType === "lecture") {
      throw new StudyPersistenceError("Save lecture study material from its lecture page.", 400);
    }
    const saved = await saveStudySet(db, user.userId, body);
    return Response.json(saved, { status: saved.duplicate ? 200 : 201 });
  } catch (error) {
    return persistenceErrorResponse(error, "We couldn't save this study set. Try again.");
  }
}
