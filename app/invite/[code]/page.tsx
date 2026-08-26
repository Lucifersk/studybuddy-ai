import { chatGPTSignInPath, chatGPTSignOutPath, getChatGPTUser } from "../../chatgpt-auth.ts";
import { ReferralLandingApp } from "../../components/ReferralLandingApp.tsx";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ code: string }> };

export default async function ReferralLandingPage({ params }: Props) {
  const { code } = await params;
  const user = await getChatGPTUser();
  return <ReferralLandingApp code={code.toUpperCase()} user={user} signInPath={chatGPTSignInPath("/invite")} signOutPath={chatGPTSignOutPath("/")} />;
}

