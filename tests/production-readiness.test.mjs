import assert from "node:assert/strict";
import fs from "node:fs/promises";
import test from "node:test";

import { ProviderTimeoutError, fetchProvider, smartFallbackAllowed } from "../app/utils/providerRuntime.ts";

test("production AI fallback requires an explicit deployment decision", () => {
  assert.equal(smartFallbackAllowed({ NODE_ENV: "development" }), true);
  assert.equal(smartFallbackAllowed({ NODE_ENV: "production" }), false);
  assert.equal(smartFallbackAllowed({ NODE_ENV: "production", BUDDY_ALLOW_SMART_FALLBACK: "true" }), true);
  assert.equal(smartFallbackAllowed({ NODE_ENV: "development", BUDDY_ALLOW_SMART_FALLBACK: "false" }), false);
});

test("provider requests time out instead of hanging indefinitely", async () => {
  const neverFinishes = (_input, init) => new Promise((_resolve, reject) => {
    init.signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
  });
  await assert.rejects(fetchProvider("https://provider.invalid", {}, neverFinishes, 5), ProviderTimeoutError);
});

test("production shell includes recovery UI and an overflow-safe mobile navigation", async () => {
  const [header, errorBoundary, notFound, styles] = await Promise.all([
    fs.readFile(new URL("../app/components/AppHeader.tsx", import.meta.url), "utf8"),
    fs.readFile(new URL("../app/error.tsx", import.meta.url), "utf8"),
    fs.readFile(new URL("../app/not-found.tsx", import.meta.url), "utf8"),
    fs.readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
  ]);
  assert.match(header, /className="mobile-nav"/);
  assert.doesNotMatch(header, /from "next\/link"/);
  assert.match(header, /<a href="\/dashboard"/);
  assert.match(styles, /\.primary-links,\.topbar-menu > \.plans-link \{ display: none; \}/);
  assert.match(errorBoundary, /Your saved study material is unchanged/);
  assert.match(notFound, /The link may be outdated/);
});
