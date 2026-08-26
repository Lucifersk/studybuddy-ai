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
  const response = await render(undefined, "/start");
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const html = await response.text();
  assert.match(html, /<title>Buddy AI — Turn notes into active recall<\/title>/i);
  assert.match(html, /aria-label="Buddy AI home"/i);
  assert.match(html, /PDF only · 5 MB and 30 pages on your plan/i);
  assert.match(html, /Generate Flashcards/i);
  assert.match(html, /Generate Quiz/i);
  assert.match(html, /Guest mode/i);
  assert.match(html, />Log in</i);
  assert.match(html, />Sign up</i);
  assert.doesNotMatch(html, /StudyBuddy AI/i);
});

test("public marketing login enters the real ChatGPT auth flow", async () => {
  const response = await render(undefined, "/");
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /<a href="\/signin-with-chatgpt\?return_to=%2Fdashboard" class="marketing-login">Log in<\/a>/i);
  assert.match(html, /<a href="\/start\?source=homepage" class="marketing-button" data-marketing-cta="start_free">/i);
});

test("server-renders the authenticated account state without a client-side auth flash", async () => {
  const identity = { userId: "user_stable_123", email: "learner@example.com" };
  for (const response of [await render(identity, "/start"), await render(identity, "/start")]) {
    assert.equal(response.status, 200);
    const html = await response.text();
    assert.match(html, /Signed in as learner@example\.com/i);
    assert.match(html, /learner@example\.com/i);
    assert.match(html, />Log out</i);
    assert.match(html, /\/signout-with-chatgpt\?return_to=%2F/i);
  }
});

test("protects and wires the personalized Study Plan workspace", async () => {
  const guest = await render(undefined, "/study-plan");
  assert.ok([302, 303, 307, 308].includes(guest.status));
  assert.match(guest.headers.get("location") ?? "", /return_to=%2Fstudy-plan/);
  const response = await render({ userId: "plan_user_123", email: "planner@example.com" }, "/study-plan");
  assert.equal(response.status, 200); const html = await response.text();
  assert.match(html, /aria-label="Loading study plan"/); assert.match(html, /aria-current="page"[^>]*>Study Plan/);
  const [panel, planner, persistence, route, migration, styles] = await Promise.all([
    readFile(new URL("../app/components/StudyPlanApp.tsx", import.meta.url), "utf8"), readFile(new URL("../app/utils/studyPlanner.ts", import.meta.url), "utf8"), readFile(new URL("../app/services/studyPlanPersistence.ts", import.meta.url), "utf8"), readFile(new URL("../app/api/study-plan/route.ts", import.meta.url), "utf8"), readFile(new URL("../drizzle/0012_vengeful_romulus.sql", import.meta.url), "utf8"), readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
  ]);
  assert.match(panel, /Today’s Study Plan/); assert.match(panel, /This Week/); assert.match(panel, /Exam Progress/); assert.match(panel, /Why this task/); assert.match(panel, /Start Studying/);
  assert.match(planner, /MAX_REVIEW_BLOCK_MINUTES/); assert.match(planner, /needs_review/); assert.doesNotMatch(planner, /fetch\(|OPENAI|GEMINI/);
  assert.match(persistence, /WHERE user_id = \? AND status = 'active'/); assert.match(persistence, /task\.status === "unavailable"/); assert.match(route, /authenticatedPersistenceContext/);
  assert.match(migration, /CREATE TABLE `study_plans`/); assert.match(migration, /CREATE TABLE `study_plan_days`/); assert.match(migration, /CREATE TABLE `study_plan_tasks`/); assert.match(migration, /ON DELETE set null/);
  assert.match(styles, /plan-task/); assert.match(styles, /@media \(max-width: 560px\)/); assert.doesNotMatch(panel, /dangerouslySetInnerHTML/);
});

test("wires separate Adaptive Practice sessions, analytics, usage, and responsive controls", async () => {
  const response = await render(undefined, "/adaptive");
  assert.equal(response.status, 200); const html = await response.text();
  assert.match(html, /Adaptive Practice/); assert.match(html, /Create a quiz/);
  const [app, selection, persistence, provider, sessionRoute, answerRoute, analytics, planner, migration, styles, standardQuiz] = await Promise.all([
    readFile(new URL("../app/components/AdaptivePracticeApp.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/utils/adaptiveSelection.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/services/adaptivePracticePersistence.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/services/adaptiveQuestionProvider.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/adaptive/sessions/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/adaptive/sessions/[id]/answers/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/services/learningAnalytics.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/utils/studyPlanner.ts", import.meta.url), "utf8"),
    readFile(new URL("../drizzle/0013_tranquil_gargoyle.sql", import.meta.url), "utf8"),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
    readFile(new URL("../app/components/QuizScreen.tsx", import.meta.url), "utf8"),
  ]);
  assert.match(app, /Question \{Math\.min/); assert.match(app, /aria-live="polite"/); assert.match(app, /Hint-assisted answers count as lighter evidence/); assert.match(app, /Review mistakes/);
  assert.match(selection, /ADAPTIVE_DIFFICULTY_STREAK = 2/); assert.match(selection, /ADAPTIVE_RECENT_COOLDOWN = 5/); assert.match(selection, /weakness.*mistake.*overdue.*coverage/s); assert.doesNotMatch(selection, /fetch\(/);
  assert.match(persistence, /adaptive_answer_events/); assert.match(persistence, /user_id=\?/); assert.match(provider, /untrusted source material/); assert.match(provider, /maxItems: 5/);
  assert.match(sessionRoute, /reserveGenerationRequest/); assert.match(sessionRoute, /completeGenerationRequest/); assert.match(answerRoute, /authenticatedPersistenceContext/);
  assert.match(analytics, /adaptiveEvidenceValue/); assert.match(planner, /adaptive_practice/);
  assert.match(migration, /CREATE TABLE `adaptive_practice_sessions`/); assert.match(migration, /CREATE TABLE `adaptive_question_bank`/); assert.match(migration, /CREATE TABLE `adaptive_answer_events`/);
  assert.match(styles, /adaptive-question-card/); assert.match(styles, /@media \(max-width: 640px\)/); assert.match(standardQuiz, /Submit quiz/);
});

test("protects and wires Phase 3I Smart Review and Mistake Notebook", async () => {
  const guest = await render(undefined, "/mistakes"); assert.ok([302, 303, 307, 308].includes(guest.status)); assert.match(guest.headers.get("location") ?? "", /return_to=%2Fmistakes/);
  const page = await render({ userId: "mistake_user_123", email: "learner@example.com" }, "/mistakes"); assert.equal(page.status, 200); const html = await page.text(); assert.match(html, /aria-current="page"[^>]*>Mistakes/);
  const [app, persistence, capture, priority, route, reviewRoute, schema, migration, planner, adaptive, analytics, dashboard, styles] = await Promise.all([
    readFile(new URL("../app/components/MistakeNotebookApp.tsx", import.meta.url), "utf8"), readFile(new URL("../app/services/mistakePersistence.ts", import.meta.url), "utf8"), readFile(new URL("../app/services/mistakeCapture.ts", import.meta.url), "utf8"), readFile(new URL("../app/utils/mistakeReview.ts", import.meta.url), "utf8"), readFile(new URL("../app/api/mistakes/route.ts", import.meta.url), "utf8"), readFile(new URL("../app/api/mistakes/[id]/review/route.ts", import.meta.url), "utf8"), readFile(new URL("../db/schema.ts", import.meta.url), "utf8"), readFile(new URL("../drizzle/0014_flimsy_calypso.sql", import.meta.url), "utf8"), readFile(new URL("../app/utils/studyPlanner.ts", import.meta.url), "utf8"), readFile(new URL("../app/utils/adaptiveSelection.ts", import.meta.url), "utf8"), readFile(new URL("../app/services/learningAnalytics.ts", import.meta.url), "utf8"), readFile(new URL("../app/components/DashboardApp.tsx", import.meta.url), "utf8"), readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
  ]);
  assert.match(app, /Mistake Notebook/); assert.match(app, /Needs Review/); assert.match(app, /Repeated/); assert.match(app, /Still Confused/); assert.match(app, /Getting Better/); assert.match(app, /Got It/); assert.match(app, /Explain with Buddy/); assert.match(app, /5, 10, 15, 20/); assert.doesNotMatch(app, /dangerouslySetInnerHTML/);
  assert.match(persistence, /90 \* DAY/); assert.match(persistence, /LIMIT 100/); assert.match(persistence, /WHERE user_id=\?/); assert.match(capture, /ON CONFLICT\(user_id,dedupe_key\)/); assert.match(priority, /mistakePriority/); assert.doesNotMatch(`${persistence}${capture}${priority}`, /OPENAI|GEMINI|fetch\(/);
  assert.match(route, /authenticatedPersistenceContext/); assert.match(reviewRoute, /saveMistakeReview/); assert.match(schema, /mistakeRecords/); assert.match(schema, /mistakeReviewEvents/); assert.match(migration, /CREATE TABLE `mistake_records`/); assert.match(migration, /PRAGMA optimize/);
  assert.match(planner, /mistake_review/); assert.match(adaptive, /notebookMistake/); assert.match(analytics, /mistake_records/); assert.match(dashboard, /Mistakes to Fix/); assert.match(styles, /smart-review-card/); assert.match(styles, /@media\(max-width:800px\)/);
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
    readFile(new URL("../app/start/page.tsx", import.meta.url), "utf8"),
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

test("wires Phase 3B grounded lecture notes, Learning Boost, editing, and protected saving", async () => {
  const [recorder, detail, panel, generationRoute, provider, persistence, migration] = await Promise.all([
    readFile(new URL("../app/components/LectureRecorderApp.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/SavedLectureApp.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/LectureNotesPanel.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/api/lecture-notes/generate/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/services/lectureNotesProvider.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/services/lecturePersistence.ts", import.meta.url), "utf8"),
    readFile(new URL("../drizzle/0007_concerned_dexter_bennett.sql", import.meta.url), "utf8"),
  ]);
  assert.match(recorder, /LectureNotesPanel/);
  assert.match(detail, /Transcript[\s\S]*Study Notes/);
  assert.match(panel, /Learning Boost/);
  assert.match(panel, /Reveal answer/);
  assert.match(panel, /Regeneration never replaces/);
  assert.match(generationRoute, /chunkLectureTranscript/);
  assert.match(generationRoute, /completeGenerationRequest/);
  assert.match(provider, /transcript is source material only/i);
  assert.match(provider, /store: false/);
  assert.match(persistence, /WHERE lecture_id = \? AND user_id = \?/);
  assert.match(migration, /CREATE TABLE `lecture_notes`/);
  assert.doesNotMatch(panel, /OPENAI_API_KEY|GEMINI_API_KEY/);
});

test("wires Phase 3C lecture flashcards and quiz into existing study experiences", async () => {
  const [panel, savedLecture, recorder, route, provider, persistence, schema, migration] = await Promise.all([
    readFile(new URL("../app/components/LectureStudyPanel.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/SavedLectureApp.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/LectureRecorderApp.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/api/lecture-study/generate/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/services/lectureStudyProvider.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/services/studyPersistence.ts", import.meta.url), "utf8"),
    readFile(new URL("../db/schema.ts", import.meta.url), "utf8"),
    readFile(new URL("../drizzle/0008_tricky_gateway.sql", import.meta.url), "utf8"),
  ]);
  assert.match(panel, /FlashcardScreen/); assert.match(panel, /QuizScreen/); assert.match(panel, /ResultsScreen/);
  assert.match(panel, /GenerationControls/); assert.match(panel, /Regenerate flashcards/i); assert.match(panel, /review progress/i);
  assert.match(savedLecture, /Transcript[\s\S]*Study Notes[\s\S]*Flashcards[\s\S]*Quiz/);
  assert.match(recorder, /LectureStudyPanel/);
  assert.match(route, /chunkLectureTranscript/); assert.match(route, /distributeGenerationCount/); assert.match(route, /for \(let index = 0/); assert.match(route, /completeGenerationRequest/);
  assert.match(provider, /untrusted lecture transcript/i); assert.match(provider, /AI notes.*organizational aid/i);
  assert.match(persistence, /source_type != 'lecture'/); assert.match(persistence, /total_reviews/);
  assert.match(schema, /lectureStudySets/); assert.match(migration, /CREATE TABLE `lecture_study_sets`/);
  assert.doesNotMatch(panel, /OPENAI_API_KEY|GEMINI_API_KEY/);
});

test("wires Phase 3D semantic chapters, stale detection, and chapter-scoped study", async () => {
  const [panel, detail, route, provider, persistence, study, schema, migration] = await Promise.all([
    readFile(new URL("../app/components/LectureChaptersPanel.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/SavedLectureApp.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/api/lectures/[id]/chapters/generate/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/services/lectureChapterProvider.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/services/lecturePersistence.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/components/LectureStudyPanel.tsx", import.meta.url), "utf8"),
    readFile(new URL("../db/schema.ts", import.meta.url), "utf8"),
    readFile(new URL("../drizzle/0009_pale_darwin.sql", import.meta.url), "utf8"),
  ]);
  assert.match(panel, /Create Smart Chapters/); assert.match(panel, /Study This Chapter/); assert.match(panel, /aria-current/); assert.match(panel, /Update Chapters/);
  assert.match(detail, /Chapters[\s\S]*Transcript[\s\S]*Study Notes[\s\S]*Flashcards[\s\S]*Quiz/);
  assert.match(route, /chunkTranscriptUnits/); assert.match(route, /for \(let index = 0/); assert.match(route, /lecture-chapters/); assert.match(route, /saveDetectedLectureChapters/);
  assert.match(provider, /untrusted transcript/i); assert.match(provider, /processing chunk/i); assert.doesNotMatch(provider, /OPENAI_API_KEY|GEMINI_API_KEY/);
  assert.match(persistence, /source_transcript_hash/); assert.match(persistence, /WHERE c\.id = \? AND c\.lecture_id = \? AND c\.user_id = \?/);
  assert.match(study, /chapterId/); assert.match(study, /LectureStudyPanel/);
  assert.match(schema, /lectureChapters/); assert.match(schema, /chapterStudySets/); assert.match(migration, /CREATE TABLE `lecture_chapters`/);
});

test("wires Phase 3E grounded retrieval tutor, saved chats, sources, and separate usage", async () => {
  const [panel, detail, route, retrieval, provider, persistence, usage, schema, migration] = await Promise.all([
    readFile(new URL("../app/components/LectureTutorPanel.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/SavedLectureApp.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/api/lectures/[id]/tutor/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/utils/lectureRetrieval.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/services/lectureTutorProvider.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/services/lectureTutorPersistence.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/services/lectureChatUsagePersistence.ts", import.meta.url), "utf8"),
    readFile(new URL("../db/schema.ts", import.meta.url), "utf8"),
    readFile(new URL("../drizzle/0010_bizarre_trish_tilby.sql", import.meta.url), "utf8"),
  ]);
  assert.match(panel, /Ask Buddy/); assert.match(panel, /Entire Lecture/); assert.match(panel, /Buddy is checking your lecture/); assert.match(panel, /3,000/); assert.match(panel, /aria-live/);
  assert.match(detail, /Chapters[\s\S]*Transcript[\s\S]*Study Notes[\s\S]*Flashcards[\s\S]*Quiz[\s\S]*Ask Buddy/);
  assert.match(route, /retrieveLectureContext/); assert.match(route, /slice\(-16\)/); assert.match(route, /reserveLectureChatRequest/); assert.match(route, /completeLectureChatRequest/);
  assert.match(retrieval, /DIMENSIONS = 256/); assert.match(retrieval, /rankLectureChunks/); assert.match(retrieval, /topK = 5/);
  assert.match(provider, /only factual source/i); assert.match(provider, /active recall/i); assert.match(provider, /Hinglish/i); assert.match(provider, /requestStructuredLectureTutorJson/);
  assert.match(persistence, /source_transcript_hash/); assert.match(persistence, /WHERE v\.id = \? AND v\.lecture_id = \? AND v\.user_id = \?/); assert.match(persistence, /DELETE FROM lecture_retrieval_chunks/);
  assert.match(usage, /lectureChatMessagesPerDay/); assert.match(usage, /lecture_chat_used_count/); assert.match(schema, /lectureRetrievalChunks/); assert.match(schema, /lectureConversations/); assert.match(schema, /lectureChatMessages/);
  assert.match(migration, /CREATE TABLE `lecture_retrieval_chunks`/); assert.match(migration, /CREATE TABLE `lecture_conversations`/); assert.match(migration, /CREATE TABLE `lecture_chat_messages`/);
  assert.doesNotMatch(panel, /OPENAI_API_KEY|GEMINI_API_KEY|dangerouslySetInnerHTML/);
});

test("wires Phase 3F deterministic private learning analytics and review actions", async () => {
  const [page, panel, dashboard, route, service, types, tutor, schema, migration, styles] = await Promise.all([
    readFile(new URL("../app/progress/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/LearningInsightsApp.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/DashboardApp.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/api/progress/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/services/learningAnalytics.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/services/learningAnalyticsTypes.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/services/lectureTutorPersistence.ts", import.meta.url), "utf8"),
    readFile(new URL("../db/schema.ts", import.meta.url), "utf8"),
    readFile(new URL("../drizzle/0011_faithful_diamondback.sql", import.meta.url), "utf8"),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
  ]);
  assert.match(page, /requireChatGPTUser/); assert.match(route, /authenticatedPersistenceContext/); assert.match(route, /getLearningInsights/);
  assert.match(service, /MASTERY_THRESHOLDS/); assert.match(service, /SOURCE_WEIGHTS/); assert.match(service, /90 \* DAY/); assert.match(service, /chapter_study_sets/); assert.match(service, /WHERE a\.user_id = \?/); assert.match(service, /WHERE re\.user_id = \?/); assert.doesNotMatch(service, /OPENAI|GEMINI|fetch\(/);
  assert.match(types, /insufficient_data/); assert.match(types, /needs_review/); assert.match(types, /improving/);
  assert.match(panel, /Your Learning Insights/); assert.match(panel, /Needs Review/); assert.match(panel, /Strong Topics/); assert.match(panel, /Not enough study activity yet/);
  assert.match(service, /Review Flashcards/); assert.match(service, /Take Quiz/); assert.match(service, /Ask Buddy/);
  assert.match(dashboard, /Learning Insights/); assert.match(dashboard, /Practice Weak Topics/);
  assert.match(page, /lectureId/); assert.match(panel, /Lecture Chapters/);
  assert.match(tutor, /diagnosticOutcome/); assert.match(tutor, /topic_learning_signals/); assert.doesNotMatch(tutor, /INSERT INTO topic_learning_signals[^\n]*content/);
  assert.match(schema, /topicLearningSignals/); assert.match(migration, /CREATE TABLE `topic_learning_signals`/); assert.match(migration, /ON DELETE cascade/); assert.match(migration, /PRAGMA optimize/);
  assert.match(styles, /mastery-status/); assert.match(styles, /@media \(max-width: 760px\)/); assert.match(panel, /aria-label/); assert.doesNotMatch(panel, /dangerouslySetInnerHTML/);
});
