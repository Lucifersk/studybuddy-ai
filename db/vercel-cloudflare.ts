type RpcStatement = { sql: string; params: unknown[] };
type RpcOperation = "first" | "all" | "run";

function proxyConfig() {
  const endpoint = process.env.CLOUDFLARE_D1_PROXY_URL?.trim();
  const token = process.env.CLOUDFLARE_D1_PROXY_TOKEN?.trim();
  if (!endpoint || !token) throw new Error("Set CLOUDFLARE_D1_PROXY_URL and CLOUDFLARE_D1_PROXY_TOKEN for the Vercel D1 connection.");
  const url = new URL(endpoint);
  if (url.protocol !== "https:") throw new Error("The Cloudflare D1 proxy must use HTTPS.");
  return { endpoint: url.toString(), token };
}

async function callProxy<T>(body: Record<string, unknown>): Promise<T> {
  const { endpoint, token } = proxyConfig();
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
    cache: "no-store",
  });
  const payload = await response.json().catch(() => null) as { result?: T; error?: string } | null;
  if (!response.ok || !payload || !("result" in payload)) {
    throw new Error(payload?.error || `Cloudflare D1 proxy returned ${response.status}.`);
  }
  return payload.result as T;
}

class RemoteStatement {
  private params: unknown[] = [];

  constructor(private readonly sql: string) {}

  bind(...values: unknown[]) {
    this.params = values;
    return this;
  }

  toRpc(): RpcStatement {
    return { sql: this.sql, params: this.params };
  }

  first<T = Record<string, unknown>>(columnName?: string) {
    return callProxy<T | null>({ operation: "first" satisfies RpcOperation, ...this.toRpc(), columnName });
  }

  all<T = Record<string, unknown>>() {
    return callProxy<{ results: T[]; success: boolean; meta: Record<string, unknown> }>({ operation: "all" satisfies RpcOperation, ...this.toRpc() });
  }

  run<T = Record<string, unknown>>() {
    return callProxy<{ results: T[]; success: boolean; meta: Record<string, unknown> }>({ operation: "run" satisfies RpcOperation, ...this.toRpc() });
  }
}

class RemoteD1 {
  prepare(sql: string) {
    return new RemoteStatement(sql);
  }

  batch(statements: RemoteStatement[]) {
    return callProxy<unknown[]>({ operation: "batch", statements: statements.map((statement) => statement.toRpc()) });
  }
}

export const env = { DB: new RemoteD1() as unknown as D1Database };
