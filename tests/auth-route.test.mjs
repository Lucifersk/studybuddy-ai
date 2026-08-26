import assert from "node:assert/strict";
import test from "node:test";

async function request(url) {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("auth-test", `${process.pid}-${Date.now()}-${Math.random()}`);
  const { default: worker } = await import(workerUrl.href);
  return worker.fetch(
    new Request(url),
    { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } },
    { waitUntil() {}, passThroughOnException() {} },
  );
}

test("local login gateway hands authentication to the deployed Sites origin", async () => {
  const response = await request("http://localhost:3000/auth/start?return_to=%2Fstart");
  assert.equal(response.status, 307);
  assert.equal(response.headers.get("location"), "https://studybuddy-ai.sk8235499.chatgpt.site/signin-with-chatgpt?return_to=%2Fstart");
});

test("deployed login gateway keeps the dispatch-owned auth route same-origin", async () => {
  const response = await request("https://studybuddy-ai.sk8235499.chatgpt.site/auth/start?return_to=%2Fdashboard");
  assert.equal(response.status, 307);
  assert.equal(response.headers.get("location"), "https://studybuddy-ai.sk8235499.chatgpt.site/signin-with-chatgpt?return_to=%2Fdashboard");
});

test("login gateway rejects reserved or external return destinations", async () => {
  const reserved = await request("http://localhost:3000/auth/start?return_to=%2Fauth%2Fstart");
  const external = await request("http://localhost:3000/auth/start?return_to=https%3A%2F%2Fevil.example");
  assert.equal(reserved.headers.get("location"), "https://studybuddy-ai.sk8235499.chatgpt.site/signin-with-chatgpt?return_to=%2F");
  assert.equal(external.headers.get("location"), "https://studybuddy-ai.sk8235499.chatgpt.site/signin-with-chatgpt?return_to=%2F");
});
