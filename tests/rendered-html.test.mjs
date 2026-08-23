import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

async function render(identity, path = "/") {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);

  return worker.fetch(
    new Request(`http://localhost${path}`, {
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

test("protects dashboard routes and server-renders authenticated navigation without private dashboard data", async () => {
  const guest = await render(undefined, "/dashboard");
  assert.ok([302, 303, 307, 308].includes(guest.status));
  assert.match(guest.headers.get("location") ?? "", /^\/signin-with-chatgpt\?return_to=%2Fdashboard/);

  const identity = { userId: "dashboard_user_123", email: "student@example.com" };
  const dashboard = await render(identity, "/dashboard");
  assert.equal(dashboard.status, 200);
  const dashboardHtml = await dashboard.text();
  assert.match(dashboardHtml, /Welcome back,[\s\S]*student/i);
  assert.match(dashboardHtml, /aria-label="Loading dashboard"/i);
  assert.match(dashboardHtml, /aria-current="page"[^>]*>Dashboard/i);
  assert.doesNotMatch(dashboardHtml, /sourceText|source_text/i);

  const detail = await render(identity, "/study/study_set_example_123");
  assert.equal(detail.status, 200);
  assert.match(await detail.text(), /Loading your saved study set/i);

  const guestReview = await render(undefined, "/review");
  assert.ok([302, 303, 307, 308].includes(guestReview.status));
  assert.match(guestReview.headers.get("location") ?? "", /^\/signin-with-chatgpt\?return_to=%2Freview/);
  const review = await render(identity, "/review");
  assert.equal(review.status, 200);
  assert.match(await review.text(), /Loading today’s review/i);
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

test("wires Phase 2G OCR as an explicit local fallback with durable extraction metadata", async () => {
  const [input, extractor, ocr, persistence, migration] = await Promise.all([
    readFile(new URL("../app/components/InputScreen.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/utils/pdfExtractor.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/utils/pdfOcr.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/services/studyPersistence.ts", import.meta.url), "utf8"),
    readFile(new URL("../drizzle/0002_perpetual_ghost_rider.sql", import.meta.url), "utf8"),
  ]);
  assert.match(extractor, /getTextContent/);
  assert.match(input, /This PDF appears to contain scanned pages/);
  assert.match(input, /Your PDF is not uploaded to an OCR service/);
  assert.match(input, /Scan PDF/);
  assert.match(input, />Cancel</);
  assert.match(ocr, /MAX_OCR_PAGES = 30/);
  assert.match(ocr, /workerPath: "\/ocr\/worker\.min\.js"/);
  assert.match(ocr, /for \(const selectedPage of selectedPages\)/);
  assert.match(persistence, /extraction_method/);
  assert.match(migration, /ADD `extraction_method` text/);
});

test("wires Phase 2H scheduled review through protected routes, deterministic logic, and saved cards", async () => {
  const [reviewPage, reviewRoute, reviewApp, flashcards, scheduler, persistence, migration] = await Promise.all([
    readFile(new URL("../app/review/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/api/reviews/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/components/ReviewApp.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/FlashcardScreen.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/utils/spacedRepetition.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/services/studyPersistence.ts", import.meta.url), "utf8"),
    readFile(new URL("../drizzle/0003_equal_captain_marvel.sql", import.meta.url), "utf8"),
  ]);
  assert.match(reviewPage, /requireChatGPTUser\(returnTo\)/);
  assert.match(reviewRoute, /authenticatedPersistenceContext/);
  assert.match(reviewRoute, /saveFlashcardReview/);
  assert.match(reviewApp, /loadReviewSessionRequest/);
  assert.match(flashcards, /Again/);
  assert.match(flashcards, /Reveal the answer before rating/);
  assert.match(flashcards, /I didn’t know it/);
  assert.match(flashcards, /I knew it/);
  assert.match(scheduler, /calculateNextReview/);
  assert.match(scheduler, /DAILY_NEW_CARD_LIMIT = 20/);
  assert.match(scheduler, /REVIEW_SESSION_LIMIT = 50/);
  assert.doesNotMatch(reviewRoute, /generate|Gemini|aiClient/i);
  assert.match(persistence, /INNER JOIN study_sets s ON s\.id = f\.study_set_id/);
  assert.match(migration, /INSERT INTO `flashcard_review_states`/);
  assert.match(migration, /ON DELETE cascade/);
});

test("wires Phase 2I exports to secured loaded decks without AI or scheduling changes", async () => {
  const [savedApp, exportMenu, exporter, detailRoute] = await Promise.all([
    readFile(new URL("../app/components/SavedStudySetApp.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/FlashcardExportMenu.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/utils/exportFlashcards.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/study-sets/[id]/route.ts", import.meta.url), "utf8"),
  ]);

  assert.match(savedApp, /FlashcardExportMenu/);
  assert.match(savedApp, /flashcards=\{studySet\.flashcards\}/);
  assert.match(exportMenu, /Export as CSV/);
  assert.match(exportMenu, /Export for Anki/);
  assert.match(exportMenu, /Preparing export/);
  assert.match(exportMenu, /No flashcards to export/);
  assert.match(exporter, /URL\.createObjectURL/);
  assert.match(exporter, /URL\.revokeObjectURL/);
  assert.match(exporter, /#separator:Tab/);
  assert.match(exporter, /#columns:Front\\tBack/);
  assert.match(detailRoute, /authenticatedPersistenceContext/);
  assert.doesNotMatch(`${exportMenu}\n${exporter}`, /Gemini|aiClient|nextReviewAt|easeFactor|review history/i);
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

test("wires Phase 2D dashboard and saved-study paths without regenerating saved content", async () => {
  const [dashboardRoute, attemptDetailRoute, dashboardPage, studyPage, dashboardApp, savedApp] = await Promise.all([
    readFile(new URL("../app/api/dashboard/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/quiz-attempts/[id]/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/dashboard/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/study/[id]/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/DashboardApp.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/SavedStudySetApp.tsx", import.meta.url), "utf8"),
  ]);
  assert.match(dashboardRoute, /getDashboardSummary/);
  assert.match(attemptDetailRoute, /getQuizAttemptDetails/);
  assert.match(dashboardPage, /requireChatGPTUser\("\/dashboard"\)/);
  assert.match(studyPage, /requireChatGPTUser\(returnTo\)/);
  assert.match(dashboardApp, /Study Sets/);
  assert.match(dashboardApp, /Recent Quiz Activity/);
  assert.match(savedApp, /loadStudySetRequest/);
  assert.match(savedApp, /saveQuizAttemptRequest/);
  assert.doesNotMatch(savedApp, /generateStudyMaterial|aiClient|\/api\/generate/);
});

test("wires Phase 2E management through protected APIs and shared accessible UI", async () => {
  const [dashboardRoute, detailRoute, dashboardApp, savedApp, actions, management, schema] = await Promise.all([
    readFile(new URL("../app/api/dashboard/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/study-sets/[id]/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/components/DashboardApp.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/SavedStudySetApp.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/StudySetActions.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/utils/studySetManagement.ts", import.meta.url), "utf8"),
    readFile(new URL("../drizzle/0000_strong_pride.sql", import.meta.url), "utf8"),
  ]);
  assert.match(dashboardRoute, /getDashboardSummary\(db, user\.userId, 100, 5, timezoneOffset\)/);
  assert.match(detailRoute, /authenticatedPersistenceContext/);
  assert.match(detailRoute, /renameStudySet/);
  assert.match(detailRoute, /deleteStudySet/);
  assert.match(dashboardApp, /Search study sets/);
  assert.match(dashboardApp, /Recently updated/);
  assert.match(dashboardApp, /Name A–Z/);
  assert.match(savedApp, /StudySetActions/);
  assert.match(actions, /Delete permanently/);
  assert.match(actions, /showModal\(\)/);
  assert.match(actions, /onCancel/);
  assert.match(actions, /disabled=\{busy\}/);
  assert.match(management, /sourceFileName/);
  assert.equal((schema.match(/ON DELETE cascade/g) ?? []).length, 5);
});
