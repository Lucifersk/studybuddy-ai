import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { readdir, readFile } from "node:fs/promises";
import { PUBLIC_PAGE_LIST, PUBLIC_PAGES } from "../app/utils/publicContent.ts";
import sitemap from "../app/sitemap.ts";
import robots from "../app/robots.ts";
import { sanitizeAnalyticsProperties } from "../app/services/productAnalyticsSchema.ts";
import { createPublicShare, getPublicDeck, getPublicShareStatus, revokePublicShare } from "../app/services/publicSharePersistence.ts";

class Statement {
  constructor(database, sql, values = []) { this.database = database; this.sql = sql; this.values = values; }
  bind(...values) { return new Statement(this.database, this.sql, values); }
  async first(column) { const row = this.database.sqlite.prepare(this.sql).get(...this.values) ?? null; return column && row ? row[column] ?? null : row; }
  async all() { return { results: this.database.sqlite.prepare(this.sql).all(...this.values) }; }
  async run() { const result = this.database.sqlite.prepare(this.sql).run(...this.values); return { success: true, meta: { changes: Number(result.changes) } }; }
}
class Database {
  constructor() { this.sqlite = new DatabaseSync(":memory:"); this.sqlite.exec("PRAGMA foreign_keys=ON"); }
  prepare(sql) { return new Statement(this, sql); }
  async batch(statements) { return Promise.all(statements.map((statement) => statement.run())); }
}
async function database() {
  const db = new Database();
  const directory = new URL("../drizzle/", import.meta.url);
  for (const name of (await readdir(directory)).filter((name) => /^\d{4}_.+\.sql$/.test(name)).sort()) {
    const migration = await readFile(new URL(name, directory), "utf8");
    for (const sql of migration.split("--> statement-breakpoint").map((value) => value.trim()).filter(Boolean)) db.sqlite.exec(sql);
  }
  return db;
}
function seedSet(db, userId, id, now = 1000) {
  db.sqlite.prepare("INSERT INTO study_sets (id,user_id,client_save_key,title,source_type,source_text,source_word_count,studied_word_count,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)").run(id, userId, `key-${id}`, "Private biology deck", "manual", "private raw source must never leak", 6, 6, now, now);
  db.sqlite.prepare("INSERT INTO flashcards (id,study_set_id,question,answer,position,created_at) VALUES (?,?,?,?,?,?)").run(`card-${id}`, id, "What is mitosis?", "Cell division producing two daughter cells.", 0, now);
}

test("public SEO inventory has unique, substantial, indexable content", () => {
  assert.equal(PUBLIC_PAGE_LIST.length, 10);
  assert.equal(new Set(PUBLIC_PAGE_LIST.map((page) => page.path)).size, PUBLIC_PAGE_LIST.length);
  assert.equal(new Set(PUBLIC_PAGE_LIST.map((page) => page.title)).size, PUBLIC_PAGE_LIST.length);
  for (const page of PUBLIC_PAGE_LIST) {
    assert.match(page.path, /^\//);
    assert.ok(page.description.length >= 80 && page.description.length <= 180);
    assert.ok(page.intro.length >= 120);
    assert.ok(page.steps.length >= 3 && page.benefits.length >= 4 && page.faqs.length >= 2);
  }
  assert.match(PUBLIC_PAGES["pdf-to-flashcards"].faqs[0].answer, /larger documents in sections/i);
});

test("sitemap and robots expose marketing routes but exclude private and tokenized routes", () => {
  const urls = sitemap().map((entry) => new URL(entry.url).pathname);
  assert.ok(urls.includes("/pdf-to-flashcards") && urls.includes("/study/biology"));
  for (const privatePath of ["/start", "/dashboard", "/shared/deck/token", "/invite/secret", "/api/usage"]) assert.ok(!urls.includes(privatePath));
  const policy = robots();
  const disallow = policy.rules[0].disallow;
  assert.ok(disallow.includes("/shared/") && disallow.includes("/study/") && disallow.includes("/dashboard") && disallow.includes("/api/"));
});

test("marketing analytics keeps only bounded acquisition fields", () => {
  assert.deepEqual(sanitizeAnalyticsProperties("marketing_cta_clicked", { marketingPageKey: "pdf_flashcards", marketingCta: "start_free", acquisitionSource: "search", utmSource: "google", utmCampaign: "fall_2026", fullUrl: "?private=yes", title: "private" }), { marketingPageKey: "pdf_flashcards", marketingCta: "start_free", acquisitionSource: "search", utmSource: "google", utmCampaign: "fall_2026" });
  assert.deepEqual(sanitizeAnalyticsProperties("marketing_page_viewed", { utmSource: "bad value with spaces", marketingPageKey: "x".repeat(65) }), {});
});

test("public flashcard sharing is opt-in, owner-only, minimal and revocable", async () => {
  const db = await database(); seedSet(db, "owner-a", "set-a");
  assert.deepEqual(await getPublicShareStatus(db, "owner-a", "set-a"), { active: false, publicPath: null, createdAt: null });
  await assert.rejects(createPublicShare(db, "owner-a", "set-a", false, 2_000), /confirm/i);
  const shared = await createPublicShare(db, "owner-a", "set-a", true, 3_000);
  assert.match(shared.publicPath, /^\/shared\/deck\/[a-f0-9]{32}$/);
  const slug = shared.publicPath.split("/").at(-1);
  const deck = await getPublicDeck(db, slug);
  assert.deepEqual(Object.keys(deck).sort(), ["cards", "sharedAt", "title"]);
  assert.deepEqual(Object.keys(deck.cards[0]).sort(), ["answer", "question"]);
  assert.equal(JSON.stringify(deck).includes("private raw source"), false);
  assert.equal(JSON.stringify(deck).includes("owner-a"), false);
  await assert.rejects(getPublicShareStatus(db, "owner-b", "set-a"), /not found/i);
  await assert.rejects(revokePublicShare(db, "owner-b", "set-a", 4_000), /not found/i);
  await revokePublicShare(db, "owner-a", "set-a", 5_000);
  await assert.rejects(getPublicDeck(db, slug), /not found/i);
  const reshared = await createPublicShare(db, "owner-a", "set-a", true, 6_000);
  assert.notEqual(reshared.publicPath, shared.publicPath);
  db.sqlite.prepare("DELETE FROM study_sets WHERE id='set-a'").run();
  assert.equal(db.sqlite.prepare("SELECT COUNT(*) count FROM public_study_set_shares").get().count, 0);
  await assert.rejects(getPublicDeck(db, reshared.publicPath.split("/").at(-1)), /not found/i);
});

test("share mutation rate limiting and indexes are enforced", async () => {
  const db = await database(); seedSet(db, "rate-user", "rate-set");
  for (let index = 0; index < 20; index += 1) await createPublicShare(db, "rate-user", "rate-set", true, 7_200_000 + index);
  await assert.rejects(createPublicShare(db, "rate-user", "rate-set", true, 7_200_100), /too many/i);
  const indexes = db.sqlite.prepare("PRAGMA index_list(public_study_set_shares)").all().map((row) => row.name);
  assert.ok(indexes.includes("public_shares_slug_unique") && indexes.includes("public_shares_owner_set_unique"));
});
