import { answerAdaptiveQuestion } from "../../../../../services/adaptivePracticePersistence.ts";
import { authenticatedPersistenceContext, persistenceErrorResponse, readJsonBody } from "../../../../../services/persistenceRoute.ts";

export const runtime = "edge";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const [{ db, user }, { id }, body] = await Promise.all([authenticatedPersistenceContext(), context.params, readJsonBody(request)]);
    return Response.json(await answerAdaptiveQuestion(db, user.userId, id, body));
  } catch (error) { return persistenceErrorResponse(error, "We couldn't save this adaptive answer."); }
}
