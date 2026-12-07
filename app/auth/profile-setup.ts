type AuthUser = {
  created_at?: string;
  last_sign_in_at?: string;
  user_metadata?: Record<string, unknown>;
} | null;

// Supabase creates a new account shortly before its first successful sign-in.
const FIRST_SIGN_IN_WINDOW_MS = 10 * 60 * 1000;

export function shouldOfferProfileSetup(user: AuthUser): boolean {
  if (!user || user.user_metadata?.profile_setup_completed === true || user.user_metadata?.profile_setup_prompted === true) return false;

  const createdAt = Date.parse(user.created_at || "");
  const signedInAt = Date.parse(user.last_sign_in_at || "");
  return Number.isFinite(createdAt) && Number.isFinite(signedInAt)
    && signedInAt >= createdAt && signedInAt - createdAt <= FIRST_SIGN_IN_WINDOW_MS;
}
