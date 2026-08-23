import { authenticatedPersistenceContext, persistenceErrorResponse, readJsonBody } from "../../services/persistenceRoute";
import { archiveStudyPlan, createStudyPlan, getStudyPlan, updateStudyPlan } from "../../services/studyPlanPersistence";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { db, user } = await authenticatedPersistenceContext();
    const today = new URL(request.url).searchParams.get("today") || "";
    return Response.json(await getStudyPlan(db, user.userId, today));
  } catch (error) { return persistenceErrorResponse(error, "We couldn't load your study plan."); }
}

export async function POST(request: Request) {
  try {
    const [{ db, user }, body] = await Promise.all([authenticatedPersistenceContext(), readJsonBody(request)]);
    return Response.json(await createStudyPlan(db, user.userId, body), { status: 201 });
  } catch (error) { return persistenceErrorResponse(error, "We couldn't create your study plan."); }
}

export async function PATCH(request: Request) {
  try {
    const [{ db, user }, body] = await Promise.all([authenticatedPersistenceContext(), readJsonBody(request)]);
    return Response.json(await updateStudyPlan(db, user.userId, body));
  } catch (error) { return persistenceErrorResponse(error, "We couldn't update your study plan."); }
}

export async function DELETE(request: Request) {
  try {
    const { db, user } = await authenticatedPersistenceContext();
    const id = new URL(request.url).searchParams.get("id") || "";
    await archiveStudyPlan(db, user.userId, id);
    return new Response(null, { status: 204 });
  } catch (error) { return persistenceErrorResponse(error, "We couldn't archive your study plan."); }
}
