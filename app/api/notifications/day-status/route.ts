import { authenticatedPersistenceContext, persistenceErrorResponse, readJsonBody } from "../../../services/persistenceRoute";
import { setDoneForToday } from "../../../services/notificationPersistence";
import { StudyPersistenceError } from "../../../services/studyPersistence";
export const runtime="edge";
export async function POST(request:Request){try{const {db,user}=await authenticatedPersistenceContext();const body=await readJsonBody(request) as Record<string,unknown>;if(Object.keys(body).some(k=>!["localDate","done"].includes(k))||typeof body.localDate!=="string"||typeof body.done!=="boolean")throw new StudyPersistenceError("Day status is invalid.",400);await setDoneForToday(db,user.userId,body.localDate,body.done);return Response.json({saved:true});}catch(error){return persistenceErrorResponse(error,"We couldn't update today's reminder status.");}}
