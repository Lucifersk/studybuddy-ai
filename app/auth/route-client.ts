import { createServerClient } from "@supabase/ssr";
import { NextResponse } from "next/server";
import { supabaseAuthConfig } from "../chatgpt-auth.ts";

export function createAuthRouteClient(request: Request, response: NextResponse) {
  const config = supabaseAuthConfig();
  if (!config) return null;
  return createServerClient(config.url, config.key, {
    cookies: {
      getAll: () => (request.headers.get("cookie") || "").split(";").flatMap((part) => {
        const index = part.indexOf("=");
        if (index < 0) return [];
        const name = part.slice(0, index).trim();
        if (!name) return [];
        try { return [{ name, value: decodeURIComponent(part.slice(index + 1)) }]; }
        catch { return []; }
      }),
      setAll: (values, headers) => {
        values.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        Object.entries(headers).forEach(([name, value]) => response.headers.set(name, value));
      },
    },
  });
}
