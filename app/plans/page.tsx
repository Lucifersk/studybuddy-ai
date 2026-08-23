import { chatGPTSignInPath, chatGPTSignOutPath, getChatGPTUser } from "../chatgpt-auth";
import { PlansApp } from "../components/PlansApp";

export const dynamic = "force-dynamic";

export default async function PlansPage() {
  const user = await getChatGPTUser();
  return <PlansApp user={user} signInPath={chatGPTSignInPath("/plans")} signOutPath={chatGPTSignOutPath("/plans")} />;
}
