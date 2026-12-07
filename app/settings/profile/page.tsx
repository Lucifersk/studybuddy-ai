import { chatGPTSignInPath, chatGPTSignOutPath, requireChatGPTUser, safeAuthReturnPath, supabaseAuthConfig } from "../../chatgpt-auth";
import { ProfileSettingsApp } from "../../components/ProfileSettingsApp";

export const dynamic = "force-dynamic";

export default async function ProfileSettingsPage({ searchParams }: { searchParams: Promise<{ setup?: string; return_to?: string }> }) {
  const query = await searchParams;
  const user = await requireChatGPTUser("/settings/profile");
  const config = supabaseAuthConfig();
  return <ProfileSettingsApp
    user={user}
    signInPath={chatGPTSignInPath("/settings/profile")}
    signOutPath={chatGPTSignOutPath("/")}
    supabaseUrl={config?.url || ""}
    publishableKey={config?.key || ""}
    setup={query.setup === "1"}
    returnTo={safeAuthReturnPath(query.return_to || "/dashboard")}
  />;
}
