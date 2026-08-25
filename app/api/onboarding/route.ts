import { getOnboardingSummary, parseOnboardingPreferences, saveOnboardingPreferences } from "../../services/onboardingPersistence.ts";
import { persistenceErrorResponse, readJsonBody } from "../../services/persistenceRoute.ts";
import { StudyPersistenceError } from "../../services/studyPersistence.ts";
import { usageRequestContext, usageResponse, type UsageRequestContext } from "../../services/usageRoute.ts";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  let context: UsageRequestContext | null = null;
  try {
    context = await usageRequestContext(request);
    return usageResponse(context, { onboarding: await getOnboardingSummary(context.db, context.actor) });
  } catch (error) {
    return persistenceErrorResponse(error, "We couldn't check your getting-started progress.");
  }
}

export async function PATCH(request: Request) {
  let context: UsageRequestContext | null = null;
  try {
    context = await usageRequestContext(request);
    if (!context.actor.userId) throw new StudyPersistenceError("Sign in to save onboarding preferences.", 401);
    const preferences = parseOnboardingPreferences(await readJsonBody(request));
    await saveOnboardingPreferences(context.db, context.actor.userId, preferences);
    return usageResponse(context, { onboarding: await getOnboardingSummary(context.db, context.actor) });
  } catch (error) {
    return persistenceErrorResponse(error, "We couldn't save your getting-started preferences.");
  }
}
