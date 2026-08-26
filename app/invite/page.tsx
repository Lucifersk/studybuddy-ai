import { chatGPTSignInPath, chatGPTSignOutPath, requireChatGPTUser } from "../chatgpt-auth.ts";
import { InviteApp } from "../components/InviteApp.tsx";

export const dynamic = "force-dynamic";

export default async function InvitePage() {
  const user = await requireChatGPTUser("/invite");
  return <InviteApp user={user} signInPath={chatGPTSignInPath("/invite")} signOutPath={chatGPTSignOutPath("/")} />;
}

