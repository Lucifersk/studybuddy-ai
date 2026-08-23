import { authenticatedPersistenceContext, persistenceErrorResponse } from "../../services/persistenceRoute";
import { getMistakeNotebook } from "../../services/mistakePersistence";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { db, user } = await authenticatedPersistenceContext(); const query = new URL(request.url).searchParams;
    return Response.json(await getMistakeNotebook(db, user.userId, { source: query.get("source"), topic: query.get("topic"), q: query.get("q") }));
  } catch (error) { return persistenceErrorResponse(error, "We couldn't load your Mistake Notebook."); }
}

