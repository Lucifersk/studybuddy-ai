import { authenticatedPersistenceContext, persistenceErrorResponse, readJsonBody } from "../../../services/persistenceRoute";
import { emailProviderConfigured, getNotificationPreferences, parseNotificationPreferences, saveNotificationPreferences } from "../../../services/notificationPersistence";

export const runtime = "edge"; export const dynamic = "force-dynamic";

export async function GET() {
  try { const { db, user } = await authenticatedPersistenceContext(); const preferences = await getNotificationPreferences(db,user); const email = emailProviderConfigured(); return Response.json({ preferences, supportedChannels:{ inApp:true,email,push:false }, emailStatus:email?"available":"not_configured" }); }
  catch (error) { return persistenceErrorResponse(error,"We couldn't load notification settings."); }
}

export async function PATCH(request: Request) {
  try { const { db,user } = await authenticatedPersistenceContext(); const preferences = parseNotificationPreferences(await readJsonBody(request)); await saveNotificationPreferences(db,user,preferences); return Response.json({ preferences, supportedChannels:{ inApp:true,email:emailProviderConfigured(),push:false }, emailStatus:emailProviderConfigured()?"available":"not_configured" }); }
  catch (error) { return persistenceErrorResponse(error,"We couldn't save notification settings."); }
}
