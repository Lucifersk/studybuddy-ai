import { NextResponse } from "next/server";
import { safeAuthReturnPath } from "../../chatgpt-auth.ts";
import { createAuthRouteClient } from "../route-client.ts";
import { shouldOfferProfileSetup } from "../profile-setup.ts";

export const runtime = "edge";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const returnTo = safeAuthReturnPath(url.searchParams.get("return_to") || "/dashboard");
  const code = url.searchParams.get("code");
  const authError = url.searchParams.get("error_description") || url.searchParams.get("error");
  if (authError) {
    return NextResponse.redirect(new URL(`/login?error=callback&return_to=${encodeURIComponent(returnTo)}`, url.origin));
  }
  const response = NextResponse.redirect(new URL(returnTo, url.origin));
  const supabase = createAuthRouteClient(request, response);
  if (!supabase || !code) return NextResponse.redirect(new URL("/login?error=callback", url.origin));
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) return NextResponse.redirect(new URL("/login?error=callback", url.origin));
  if (shouldOfferProfileSetup(data.user)) {
    const { error: promptError } = await supabase.auth.updateUser({ data: { profile_setup_prompted: true } });
    if (promptError) return response;
    const setup = new URL("/settings/profile", url.origin);
    setup.searchParams.set("setup", "1");
    setup.searchParams.set("return_to", returnTo);
    response.headers.set("location", setup.toString());
  }
  return response;
}
