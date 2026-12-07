import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

// Existing app-facing names remain while Sites authentication is replaced.
export type ChatGPTUser = {
  userId: string;
  displayName: string;
  email: string;
  fullName: string | null;
};

export function supabaseAuthConfig() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  return url && key ? { url, key } : null;
}

export async function getChatGPTUser(): Promise<ChatGPTUser | null> {
  const config = supabaseAuthConfig();
  if (!config) return null;
  const cookieStore = await cookies();
  const supabase = createServerClient(config.url, config.key, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (values) => {
        try {
          values.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // Server Components cannot write cookies; route handlers can.
        }
      },
    },
  });
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user?.email) return null;
  const fullName = typeof data.user.user_metadata?.full_name === "string"
    ? data.user.user_metadata.full_name.trim() || null
    : null;
  return {
    userId: data.user.id,
    email: data.user.email,
    fullName,
    displayName: fullName || data.user.email,
  };
}

export async function requireChatGPTUser(returnTo: string): Promise<ChatGPTUser> {
  const user = await getChatGPTUser();
  if (user) return user;
  redirect(chatGPTSignInPath(returnTo));
}

export function safeAuthReturnPath(value: string): string {
  if (!value.startsWith("/") || value.startsWith("//")) return "/";
  try {
    const url = new URL(value, "https://app.local");
    if (url.origin !== "https://app.local") return "/";
    if (["/auth/start", "/auth/callback", "/auth/logout", "/login"].includes(url.pathname)) return "/";
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return "/";
  }
}

export function chatGPTSignInPath(returnTo: string): string {
  return `/auth/start?return_to=${encodeURIComponent(safeAuthReturnPath(returnTo))}`;
}

export function chatGPTSignOutPath(returnTo = "/"): string {
  return `/auth/logout?return_to=${encodeURIComponent(safeAuthReturnPath(returnTo))}`;
}
