import { safeAuthReturnPath, supabaseAuthConfig } from "../chatgpt-auth.ts";
import { PRIVATE_ROBOTS } from "../utils/seo.ts";
import { LoginForm } from "./LoginForm.tsx";

export const metadata = PRIVATE_ROBOTS;
export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ return_to?: string; error?: string }> }) {
  const query = await searchParams;
  const config = supabaseAuthConfig();
  return <LoginForm returnTo={safeAuthReturnPath(query.return_to || "/dashboard")} supabaseUrl={config?.url || ""} publishableKey={config?.key || ""} callbackError={query.error === "callback"} />;
}
