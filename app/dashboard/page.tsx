import { chatGPTSignInPath, chatGPTSignOutPath, requireChatGPTUser } from "../chatgpt-auth";
import { DashboardApp } from "../components/DashboardApp";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const user = await requireChatGPTUser("/dashboard");
  return <DashboardApp user={user} signInPath={chatGPTSignInPath("/dashboard")} signOutPath={chatGPTSignOutPath("/")} />;
}
