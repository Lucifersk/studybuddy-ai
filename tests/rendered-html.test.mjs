import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

async function render(identity) {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);

  return worker.fetch(
    new Request("http://localhost/", {
      headers: {
        accept: "text/html",
        ...(identity ? {
          "oai-authenticated-user-id": identity.userId,
          "oai-authenticated-user-email": identity.email,
        } : {}),
      },
    }),
    { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } },
    { waitUntil() {}, passThroughOnException() {} },
  );
}

test("server-renders the Buddy AI study workspace", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const html = await response.text();
  assert.match(html, /<title>Buddy AI — Turn notes into study superpowers<\/title>/i);
  assert.match(html, /aria-label="Buddy AI home"/i);
  assert.match(html, /PDF only · maximum 15 MB and 100 pages/i);
  assert.match(html, /Generate Flashcards/i);
  assert.match(html, /Generate Quiz/i);
  assert.match(html, /Guest mode/i);
  assert.match(html, />Log in</i);
  assert.match(html, />Sign up</i);
  assert.doesNotMatch(html, /StudyBuddy AI/i);
});

test("server-renders the authenticated account state without a client-side auth flash", async () => {
  const identity = { userId: "user_stable_123", email: "learner@example.com" };
  for (const response of [await render(identity), await render(identity)]) {
    assert.equal(response.status, 200);
    const html = await response.text();
    assert.match(html, /Signed in as learner@example\.com/i);
    assert.match(html, /learner@example\.com/i);
    assert.match(html, />Log out</i);
    assert.match(html, /\/signout-with-chatgpt\?return_to=%2F/i);
  }
});

test("keeps Phase 2A large-PDF behavior wired into the app", async () => {
  const [input, buddyApp, chunker, processor, deduper] = await Promise.all([
    readFile(new URL("../app/components/InputScreen.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/BuddyApp.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/utils/pdfChunker.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/utils/processPdfChunks.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/utils/deduplicateQuestions.ts", import.meta.url), "utf8"),
  ]);

  assert.match(input, /Study complete PDF/);
  assert.match(input, /Study selected pages/);
  assert.match(input, /Use first 2,000 words/);
  assert.match(buddyApp, /processPdfChunksSequentially/);
  assert.match(buddyApp, /generationCache/);
  assert.match(chunker, /PDF_CHUNK_TARGET = 1500/);
  assert.match(processor, /for \(let index = results\.length; index < chunks\.length; index \+= 1\)/);
  assert.match(deduper, /LARGE_PDF_FLASHCARD_LIMIT = 36/);
  assert.match(deduper, /LARGE_PDF_QUIZ_LIMIT = 24/);
});

test("keeps auth identity server-side and preserves local study state across auth redirects", async () => {
  const [page, auth, app] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/chatgpt-auth.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/components/BuddyApp.tsx", import.meta.url), "utf8"),
  ]);

  assert.match(page, /dynamic = "force-dynamic"/);
  assert.match(page, /getChatGPTUser/);
  assert.match(auth, /oai-authenticated-user-id/);
  assert.match(auth, /oai-authenticated-user-email/);
  assert.match(app, /sessionStorage\.setItem\(AUTH_STUDY_SESSION_KEY/);
  assert.match(app, /sessionStorage\.removeItem\(AUTH_STUDY_SESSION_KEY/);
  assert.doesNotMatch(app, /password|auth.*secret/i);
});

test("keeps persistence behind authenticated server routes and a dedicated data layer", async () => {
  const [studyRoute, detailRoute, attemptRoute, persistence, client, schema, hosting] = await Promise.all([
    readFile(new URL("../app/api/study-sets/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/study-sets/[id]/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/quiz-attempts/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/services/studyPersistence.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/services/studyPersistenceClient.ts", import.meta.url), "utf8"),
    readFile(new URL("../db/schema.ts", import.meta.url), "utf8"),
    readFile(new URL("../.openai/hosting.json", import.meta.url), "utf8"),
  ]);
  for (const route of [studyRoute, detailRoute, attemptRoute]) assert.match(route, /authenticatedPersistenceContext/);
  assert.match(persistence, /WHERE id = \? AND user_id = \?/);
  assert.match(persistence, /db\.batch\(/);
  assert.doesNotMatch(client, /userId/);
  assert.match(schema, /studySets/);
  assert.match(schema, /quizAttempts/);
  assert.equal(JSON.parse(hosting).d1, "DB");
});
