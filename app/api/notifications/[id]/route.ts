import { authenticatedPersistenceContext, persistenceErrorResponse } from "../../../services/persistenceRoute";
import { dismissInAppReminder, markInAppReminderRead } from "../../../services/notificationPersistence";
export const runtime="edge";
export async function DELETE(_request:Request,{params}:{params:Promise<{id:string}>}){try{const {db,user}=await authenticatedPersistenceContext();const {id}=await params;await dismissInAppReminder(db,user.userId,id);return new Response(null,{status:204});}catch(error){return persistenceErrorResponse(error,"We couldn't dismiss this reminder.");}}
export async function PATCH(_request:Request,{params}:{params:Promise<{id:string}>}){try{const {db,user}=await authenticatedPersistenceContext();const {id}=await params;await markInAppReminderRead(db,user.userId,id);return new Response(null,{status:204});}catch(error){return persistenceErrorResponse(error,"We couldn't update this reminder.");}}
