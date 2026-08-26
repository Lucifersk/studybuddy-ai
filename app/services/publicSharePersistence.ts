import { StudyPersistenceError, type D1DatabaseLike } from "./studyPersistence.ts";

const ID = /^[A-Za-z0-9_-]{1,128}$/;
const SLUG = /^[a-f0-9]{32}$/;
const MUTATIONS_PER_HOUR = 20;

type ShareRow = { id: string; study_set_id: string; public_slug: string; is_active: number; created_at: number; updated_at: number; revoked_at: number | null };

export type PublicShareStatus = { active: boolean; publicPath: string | null; createdAt: number | null };
export type PublicDeck = { title: string; cards: { question: string; answer: string }[]; sharedAt: number };

function validateId(id: string) {
  if (!ID.test(id)) throw new StudyPersistenceError("Study set not found.", 404);
}

function newSlug() { return crypto.randomUUID().replaceAll("-", ""); }

async function ownedSet(db: D1DatabaseLike, userId: string, studySetId: string) {
  validateId(studySetId);
  const row = await db.prepare(`SELECT s.id,COUNT(f.id) card_count FROM study_sets s LEFT JOIN flashcards f ON f.study_set_id=s.id WHERE s.id=? AND s.user_id=? GROUP BY s.id LIMIT 1`).bind(studySetId, userId).first<{ id: string; card_count: number }>();
  if (!row) throw new StudyPersistenceError("Study set not found.", 404);
  if (Number(row.card_count) < 1) throw new StudyPersistenceError("Add flashcards before creating a public deck link.", 400);
}

async function consumeMutation(db: D1DatabaseLike, userId: string, now: number) {
  const windowStart = Math.floor(now / 3_600_000) * 3_600_000;
  await db.prepare(`INSERT INTO public_share_rate_windows (id,user_id,window_start,request_count,updated_at) VALUES (?,?,?,?,?) ON CONFLICT(user_id,window_start) DO UPDATE SET request_count=public_share_rate_windows.request_count+1,updated_at=excluded.updated_at`).bind(crypto.randomUUID(), userId, windowStart, 1, now).run();
  const row = await db.prepare("SELECT request_count FROM public_share_rate_windows WHERE user_id=? AND window_start=?").bind(userId, windowStart).first<{ request_count: number }>();
  if (!row || Number(row.request_count) > MUTATIONS_PER_HOUR) throw new StudyPersistenceError("Too many sharing changes. Try again later.", 429);
}

async function shareEvent(db: D1DatabaseLike, userId: string, name: "share_created" | "share_revoked", id: string, now: number) {
  try {
    const [{ trackServerEvent }, { actorForUser, resolveAuthenticatedPlan }] = await Promise.all([import("./productAnalyticsPersistence.ts"), import("./usagePersistence.ts")]);
    const actor = actorForUser(userId, await resolveAuthenticatedPlan(db, userId));
    await trackServerEvent(db, actor, name, { feature: "public_sharing" }, { dedupeKey: `public-share:${id}:${name}:${now}`, occurredAt: now });
  } catch { /* Sharing must not fail because optional analytics is unavailable. */ }
}

export async function getPublicShareStatus(db: D1DatabaseLike, userId: string, studySetId: string): Promise<PublicShareStatus> {
  validateId(studySetId);
  const owner = await db.prepare("SELECT id FROM study_sets WHERE id=? AND user_id=? LIMIT 1").bind(studySetId, userId).first<{ id: string }>();
  if (!owner) throw new StudyPersistenceError("Study set not found.", 404);
  const row = await db.prepare("SELECT id,study_set_id,public_slug,is_active,created_at,updated_at,revoked_at FROM public_study_set_shares WHERE owner_user_id=? AND study_set_id=? LIMIT 1").bind(userId, studySetId).first<ShareRow>();
  return row?.is_active ? { active: true, publicPath: `/shared/deck/${row.public_slug}`, createdAt: row.created_at } : { active: false, publicPath: null, createdAt: null };
}

export async function createPublicShare(db: D1DatabaseLike, userId: string, studySetId: string, confirmed: boolean, now = Date.now()): Promise<PublicShareStatus> {
  if (!confirmed) throw new StudyPersistenceError("Confirm that this flashcard deck can be viewed by anyone with the link.", 400);
  await consumeMutation(db, userId, now);
  await ownedSet(db, userId, studySetId);
  const existing = await db.prepare("SELECT id,study_set_id,public_slug,is_active,created_at,updated_at,revoked_at FROM public_study_set_shares WHERE owner_user_id=? AND study_set_id=? LIMIT 1").bind(userId, studySetId).first<ShareRow>();
  if (existing?.is_active) return { active: true, publicPath: `/shared/deck/${existing.public_slug}`, createdAt: existing.created_at };
  const slug = newSlug();
  const id = existing?.id || crypto.randomUUID();
  if (existing) await db.prepare("UPDATE public_study_set_shares SET public_slug=?,is_active=1,updated_at=?,revoked_at=NULL WHERE id=? AND owner_user_id=?").bind(slug, now, id, userId).run();
  else await db.prepare("INSERT INTO public_study_set_shares (id,owner_user_id,study_set_id,public_slug,is_active,created_at,updated_at,revoked_at) VALUES (?,?,?,?,1,?,?,NULL)").bind(id, userId, studySetId, slug, now, now).run();
  await shareEvent(db, userId, "share_created", id, now);
  return { active: true, publicPath: `/shared/deck/${slug}`, createdAt: existing?.created_at || now };
}

export async function revokePublicShare(db: D1DatabaseLike, userId: string, studySetId: string, now = Date.now()) {
  await consumeMutation(db, userId, now);
  validateId(studySetId);
  const row = await db.prepare("SELECT id FROM public_study_set_shares WHERE owner_user_id=? AND study_set_id=? AND is_active=1 LIMIT 1").bind(userId, studySetId).first<{ id: string }>();
  if (!row) throw new StudyPersistenceError("Active public link not found.", 404);
  await db.prepare("UPDATE public_study_set_shares SET is_active=0,updated_at=?,revoked_at=? WHERE id=? AND owner_user_id=?").bind(now, now, row.id, userId).run();
  await shareEvent(db, userId, "share_revoked", row.id, now);
}

export async function getPublicDeck(db: D1DatabaseLike, slug: string): Promise<PublicDeck> {
  if (!SLUG.test(slug)) throw new StudyPersistenceError("Public deck not found.", 404);
  const share = await db.prepare(`SELECT s.title,p.created_at FROM public_study_set_shares p JOIN study_sets s ON s.id=p.study_set_id WHERE p.public_slug=? AND p.is_active=1 LIMIT 1`).bind(slug).first<{ title: string; created_at: number }>();
  if (!share) throw new StudyPersistenceError("Public deck not found.", 404);
  const rows = await db.prepare(`SELECT f.question,f.answer FROM flashcards f JOIN public_study_set_shares p ON p.study_set_id=f.study_set_id WHERE p.public_slug=? AND p.is_active=1 ORDER BY f.position ASC LIMIT 200`).bind(slug).all<{ question: string; answer: string }>();
  if (!rows.results.length) throw new StudyPersistenceError("Public deck not found.", 404);
  return { title: share.title, cards: rows.results.map((row) => ({ question: row.question, answer: row.answer })), sharedAt: share.created_at };
}

