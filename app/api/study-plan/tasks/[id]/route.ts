import { authenticatedPersistenceContext, persistenceErrorResponse, readJsonBody } from "../../../../services/persistenceRoute";
import { updateStudyPlanTask } from "../../../../services/studyPlanPersistence";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const [{ db, user }, body, { id }] = await Promise.all([authenticatedPersistenceContext(), readJsonBody(request), params]);
    return Response.json(await updateStudyPlanTask(db, user.userId, id, body));
  } catch (error) { return persistenceErrorResponse(error, "We couldn't update this study task."); }
}
