import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

async function render() {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);

  return worker.fetch(
    new Request("http://localhost/", { headers: { accept: "text/html" } }),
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
  assert.doesNotMatch(html, /StudyBuddy AI/i);
});

test("keeps Phase 2A large-PDF behavior wired into the app", async () => {
  const [input, page, chunker, processor, deduper] = await Promise.all([
    readFile(new URL("../app/components/InputScreen.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/utils/pdfChunker.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/utils/processPdfChunks.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/utils/deduplicateQuestions.ts", import.meta.url), "utf8"),
  ]);

  assert.match(input, /Study complete PDF/);
  assert.match(input, /Study selected pages/);
  assert.match(input, /Use first 2,000 words/);
  assert.match(page, /processPdfChunksSequentially/);
  assert.match(page, /generationCache/);
  assert.match(chunker, /PDF_CHUNK_TARGET = 1500/);
  assert.match(processor, /for \(let index = results\.length; index < chunks\.length; index \+= 1\)/);
  assert.match(deduper, /LARGE_PDF_FLASHCARD_LIMIT = 36/);
  assert.match(deduper, /LARGE_PDF_QUIZ_LIMIT = 24/);
});
