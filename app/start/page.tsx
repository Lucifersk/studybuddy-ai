import { BuddyApp } from "../components/BuddyApp";
import { chatGPTSignInPath, chatGPTSignOutPath, getChatGPTUser } from "../chatgpt-auth";
import { headers } from "next/headers";
import { effectiveExperiment } from "../services/experimentRegistry.ts";
import { controlExperimentAssignment } from "../services/experimentAssignment.ts";
import { resolveExperimentAssignment } from "../services/experimentPersistence.ts";
import type { ExperimentAssignment } from "../services/experimentTypes.ts";
import { readBuddyGuestId } from "../services/usageRoute.ts";
import { actorForGuest, actorForUser, resolveAuthenticatedPlan } from "../services/usagePersistence.ts";
import { PRIVATE_ROBOTS } from "../utils/seo";

export const dynamic = "force-dynamic";
export const metadata = PRIVATE_ROBOTS;

async function onboardingExperiment(user: Awaited<ReturnType<typeof getChatGPTUser>>): Promise<ExperimentAssignment<"onboarding_primary_cta">> {
  const definition = effectiveExperiment("onboarding_primary_cta");
  if (definition.status !== "running") return controlExperimentAssignment(definition);
  const requestHeaders = await headers();
  if (requestHeaders.get("dnt") === "1" || requestHeaders.get("sec-gpc") === "1") return controlExperimentAssignment(definition);
  const guestId = readBuddyGuestId(requestHeaders.get("cookie") || "");
  if (!user && !guestId) return controlExperimentAssignment(definition, true);
  try {
    const { getD1Database } = await import("../../db/d1.ts");
    const db = getD1Database();
    const actor = user ? actorForUser(user.userId, await resolveAuthenticatedPlan(db, user.userId)) : actorForGuest(guestId!);
    return await resolveExperimentAssignment(db, actor, "onboarding_primary_cta", { priorGuestId: guestId });
  } catch { return controlExperimentAssignment(definition); }
}

export default async function StartPage() {
  const user = await getChatGPTUser();
  return <BuddyApp user={user} signInPath={chatGPTSignInPath("/start")} signOutPath={chatGPTSignOutPath("/")} onboardingExperiment={await onboardingExperiment(user)} entryMode="study" />;
}

