import { safeAuthReturnPath } from "../../chatgpt-auth.ts";

export const runtime = "edge";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const returnTo = safeAuthReturnPath(url.searchParams.get("return_to") || "/");
  const destination = new URL("/login", url.origin);
  destination.searchParams.set("return_to", returnTo);
  return Response.redirect(destination, 307);
}
