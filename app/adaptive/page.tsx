import { chatGPTSignInPath, chatGPTSignOutPath, getChatGPTUser } from "../chatgpt-auth";
import { AdaptivePracticeApp } from "../components/AdaptivePracticeApp";

export const dynamic = "force-dynamic";

export default async function AdaptivePracticePage() {
  const user = await getChatGPTUser();
  return <AdaptivePracticeApp user={user} signInPath={chatGPTSignInPath("/adaptive")} signOutPath={chatGPTSignOutPath("/")} />;
}
