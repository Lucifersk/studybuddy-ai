interface Env {
  DB: D1Database;
  BUDDY_D1_PROXY_TOKEN?: string;
}

type ProxyStatement = { sql: string; params?: unknown[]; columnName?: string };
type ProxyBody = { operation?: string; sql?: string; params?: unknown[]; columnName?: string; statements?: ProxyStatement[] };

async function sameSecret(received: string, expected: string) {
  const encoder = new TextEncoder();
  const left = encoder.encode(received);
  const right = encoder.encode(expected);
  if (left.length !== right.length) return false;
  let mismatch = 0;
  for (let index = 0; index < left.length; index++) mismatch |= left[index] ^ right[index];
  return mismatch === 0;
}

function validStatement(value: unknown): value is ProxyStatement {
  if (!value || typeof value !== "object") return false;
  const statement = value as ProxyStatement;
  return typeof statement.sql === "string" && statement.sql.length > 0 && statement.sql.length <= 100_000
    && (statement.params === undefined || (Array.isArray(statement.params) && statement.params.length <= 1000));
}

async function handleD1Proxy(request: Request, env: Env) {
  const configuredToken = env.BUDDY_D1_PROXY_TOKEN;
  const authorization = request.headers.get("authorization") || "";
  const suppliedToken = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!configuredToken || configuredToken.length < 32 || !(await sameSecret(suppliedToken, configuredToken))) {
    return new Response("Not found", { status: 404 });
  }
  const contentLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > 8 * 1024 * 1024) return Response.json({ error: "Request too large." }, { status: 413 });

  try {
    const body = await request.json() as ProxyBody;
    if (body.operation === "batch") {
      if (!Array.isArray(body.statements) || body.statements.length > 100 || !body.statements.every(validStatement)) {
        return Response.json({ error: "Invalid database operation." }, { status: 400 });
      }
      const statements = body.statements.map((statement) => env.DB.prepare(statement.sql).bind(...(statement.params || []) as never[]));
      return Response.json({ result: await env.DB.batch(statements) }, { headers: { "Cache-Control": "no-store" } });
    }

    const operation = body.operation;
    if (!["first", "all", "run"].includes(operation || "") || !validStatement(body)) {
      return Response.json({ error: "Invalid database operation." }, { status: 400 });
    }
    const statement = env.DB.prepare(body.sql).bind(...(body.params || []) as never[]);
    const result = operation === "first"
      ? await statement.first(body.columnName)
      : operation === "all" ? await statement.all() : await statement.run();
    return Response.json({ result }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    // Do not return SQL, parameters, or row contents to callers on database errors.
    return Response.json({ error: "Database operation failed." }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}


export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname !== "/__internal/d1") {
      return new Response("Not found", { status: 404 });
    }

    if (request.method !== "POST") {
      return new Response("Method not allowed", {
        status: 405,
        headers: { Allow: "POST" }
      });
    }

    return handleD1Proxy(request, env);
  }
};
