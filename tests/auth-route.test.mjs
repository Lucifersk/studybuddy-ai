import assert from "node:assert/strict";
import test from "node:test";

async function request(url, headers = {}, method = "GET") {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("auth-test", `${process.pid}-${Date.now()}-${Math.random()}`);
  const { default: worker } = await import(workerUrl.href);
  return worker.fetch(
    new Request(url, { headers, method }),
    { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } },
    { waitUntil() {}, passThroughOnException() {} },
  );
}

test("login gateway stays on the current origin", async () => {
  for (const origin of ["http://localhost:3000", "https://buddy.example"]) {
    const response = await request(`${origin}/auth/start?return_to=%2Fdashboard`);
    assert.equal(response.status, 307);
    assert.equal(response.headers.get("location"), `${origin}/login?return_to=%2Fdashboard`);
  }
});

test("login gateway rejects reserved and external return destinations", async () => {
  for (const target of ["/auth/start", "/auth/callback", "/auth/logout", "/login", "https://evil.example", "//evil.example"]) {
    const response = await request(`http://localhost:3000/auth/start?return_to=${encodeURIComponent(target)}`);
    assert.equal(response.headers.get("location"), "http://localhost:3000/login?return_to=%2F");
  }
});

test("login page reflects configuration safely and does not expose a secret", async () => {
  const response = await request("http://localhost:3000/login", { accept: "text/html" });
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /Continue with Google/);
  assert.match(html, /Send six-digit code/);
  const googleButton = html.match(/<button type="button" class="buddy-login-google"([^>]*)>/);
  assert.ok(googleButton, "Google sign-in button should render");
  assert.equal(html.includes("Login is not configured yet"), /\bdisabled\b/.test(googleButton[1]));
  assert.doesNotMatch(html, /service.role|GROQ_API_KEY/i);
});

test("forged legacy identity headers do not authenticate a protected page", async () => {
  const response = await request("http://localhost:3000/dashboard", {
    "oai-authenticated-user-id": "forged-user",
    "oai-authenticated-user-email": "fake@example.com",
  });
  assert.ok([302, 303, 307, 308].includes(response.status));
  assert.equal(response.headers.get("location"), "/auth/start?return_to=%2Fdashboard");
});

test("profile details require a real signed-in session", async () => {
  const response = await request("http://localhost:3000/settings/profile", { accept: "text/html" });
  assert.ok([302, 303, 307, 308].includes(response.status));
  assert.equal(response.headers.get("location"), "/auth/start?return_to=%2Fsettings%2Fprofile");
});

test("logout requires POST and returns to a safe path", async () => {
  const get = await request("http://localhost:3000/auth/logout?return_to=%2Fdashboard");
  assert.equal(get.status, 405);
  const post = await request("http://localhost:3000/auth/logout?return_to=%2Fdashboard", {}, "POST");
  assert.ok([302, 303, 307, 308].includes(post.status));
  assert.equal(post.headers.get("location"), "http://localhost:3000/dashboard");
});
