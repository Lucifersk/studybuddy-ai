import { chatGPTDispatchSignInPath } from "../../chatgpt-auth.ts";
import { PUBLIC_ORIGIN } from "../../utils/seo.ts";

export const runtime = "edge";

function isLocalDevelopmentHost(hostname: string) {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1";
}

export async function GET(request: Request) {
  const requestUrl = new URL(request.url);
  const returnTo = requestUrl.searchParams.get("return_to") || "/";
  const dispatchPath = chatGPTDispatchSignInPath(returnTo);
  const authOrigin = isLocalDevelopmentHost(requestUrl.hostname) ? PUBLIC_ORIGIN : requestUrl.origin;
  return Response.redirect(new URL(dispatchPath, authOrigin), 307);
}
