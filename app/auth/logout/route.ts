import { NextResponse } from "next/server";
import { safeAuthReturnPath } from "../../chatgpt-auth.ts";
import { createAuthRouteClient } from "../route-client.ts";

export const runtime = "edge";

export async function POST(request: Request) {
  const url = new URL(request.url);
  const destination = new URL(safeAuthReturnPath(url.searchParams.get("return_to") || "/"), url.origin);
  const response = NextResponse.redirect(destination);
  const supabase = createAuthRouteClient(request, response);
  if (supabase) await supabase.auth.signOut();
  return response;
}
