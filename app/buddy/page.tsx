import { BuddyApp } from "../components/BuddyApp";
import { chatGPTSignInPath, chatGPTSignOutPath, getChatGPTUser } from "../chatgpt-auth";
import { controlExperimentAssignment } from "../services/experimentAssignment";
import { effectiveExperiment } from "../services/experimentRegistry";
import { PRIVATE_ROBOTS } from "../utils/seo";

export const dynamic = "force-dynamic";
export const metadata = PRIVATE_ROBOTS;

export default async function BuddyPage() {
  const user = await getChatGPTUser();
  return <BuddyApp
    user={user}
    signInPath={chatGPTSignInPath("/buddy")}
    signOutPath={chatGPTSignOutPath("/")}
    onboardingExperiment={controlExperimentAssignment(effectiveExperiment("onboarding_primary_cta"))}
    entryMode="chat"
  />;
}
