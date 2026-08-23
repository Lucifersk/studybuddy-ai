import { chatGPTSignInPath, chatGPTSignOutPath, requireChatGPTUser } from "../chatgpt-auth";
import { StudyPlanApp } from "../components/StudyPlanApp";

export const dynamic = "force-dynamic";

export default async function StudyPlanPage() {
  const returnTo = "/study-plan";
  const user = await requireChatGPTUser(returnTo);
  return <StudyPlanApp user={user} signInPath={chatGPTSignInPath(returnTo)} signOutPath={chatGPTSignOutPath("/")} />;
}
