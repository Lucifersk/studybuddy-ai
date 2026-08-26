import type { ChatGPTUser } from "../chatgpt-auth.ts";
import { REFERRAL_CONFIG, REFERRAL_COOKIE } from "../utils/referralConfig.ts";
import type { D1DatabaseLike } from "./studyPersistence.ts";
import { StudyPersistenceError } from "./studyPersistence.ts";

const CODE_PATTERN = /^[A-HJ-NP-Z2-9]{10}$/;
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const DAY_MS = 86_400_000;

type ProfileRow = { user_id: string; referral_code: string; account_email_hash: string; created_at: number };
type ReferralRow = {
  id: string;
  referrer_user_id: string;
  referred_user_id: string;
  referral_code: string;
  status: "pending" | "qualified" | "rewarded" | "rejected";
  attributed_at: number;
  expires_at: number;
  qualified_at: number | null;
  rewarded_at: number | null;
  referrer_reward_amount: number;
  referred_reward_amount: number;
};

export type ReferralSummary = {
  referralCode: string;
  referralPath: string;
  friendsJoined: number;
  qualifiedFriends: number;
  rewardsEarned: number;
  bonusCreditsAvailable: number;
  monthlyRewards: number;
  monthlyRewardCap: number;
  rewardCreditsPerPerson: number;
  recent: Array<{ id: string; status: "pending" | "reward_earned" | "ineligible"; joinedAt: number; rewardedAt: number | null }>;
};

function randomCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(REFERRAL_CONFIG.codeLength));
  return Array.from(bytes, (value) => ALPHABET[value % ALPHABET.length]).join("");
}

async function emailHash(email: string) {
  const data = new TextEncoder().encode(email.trim().toLowerCase());
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest), (value) => value.toString(16).padStart(2, "0")).join("");
}

export function utcReferralMonth(now = Date.now()) {
  return new Date(now).toISOString().slice(0, 7);
}

export function validReferralCode(code: string) {
  return CODE_PATTERN.test(code);
}

export function readCookie(request: Request, name: string) {
  const raw = request.headers.get("cookie") || "";
  for (const part of raw.split(";")) {
    const [key, ...value] = part.trim().split("=");
    if (key === name) return decodeURIComponent(value.join("="));
  }
  return null;
}

export function parseReferralCookie(request: Request, now = Date.now()) {
  const raw = readCookie(request, REFERRAL_COOKIE);
  if (!raw) return null;
  const [code, timestampText] = raw.split(".");
  const attributedAt = Number(timestampText);
  if (!validReferralCode(code) || !Number.isInteger(attributedAt) || attributedAt > now + 60_000 || now - attributedAt > REFERRAL_CONFIG.attributionDays * DAY_MS) return null;
  return { code, attributedAt };
}

export async function enforceReferralRateLimit(db: D1DatabaseLike, actorKey: string, action: string, limit: number, now = Date.now()) {
  const windowStart = Math.floor(now / 3_600_000) * 3_600_000;
  const row = await db.prepare(`
    INSERT INTO referral_rate_windows (id,actor_key,action,window_start,request_count,updated_at)
    VALUES (?,?,?,?,1,?)
    ON CONFLICT(actor_key,action,window_start) DO UPDATE SET request_count=request_count+1,updated_at=excluded.updated_at
    WHERE request_count < ?
    RETURNING request_count
  `).bind(`${actorKey}:${action}:${windowStart}`, actorKey, action, windowStart, now, limit).first<{ request_count: number }>();
  if (!row) throw new StudyPersistenceError("Too many referral attempts. Please try again later.", 429);
}

export async function publicReferralProfile(db: D1DatabaseLike, code: string) {
  if (!validReferralCode(code)) return null;
  return db.prepare("SELECT user_id,referral_code,account_email_hash,created_at FROM referral_profiles WHERE referral_code=?").bind(code).first<ProfileRow>();
}

export async function ensureReferralProfile(db: D1DatabaseLike, user: Pick<ChatGPTUser, "userId" | "email">, now = Date.now()) {
  const existing = await db.prepare("SELECT user_id,referral_code,account_email_hash,created_at FROM referral_profiles WHERE user_id=?").bind(user.userId).first<ProfileRow>();
  if (existing) return existing;
  await enforceReferralRateLimit(db, `user:${user.userId}`, "profile_create", REFERRAL_CONFIG.profileCreatesPerHour, now);
  const hash = await emailHash(user.email);
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const code = randomCode();
    try {
      await db.prepare("INSERT INTO referral_profiles (user_id,referral_code,account_email_hash,created_at,updated_at) VALUES (?,?,?,?,?)")
        .bind(user.userId, code, hash, now, now).run();
      return { user_id: user.userId, referral_code: code, account_email_hash: hash, created_at: now };
    } catch (error) {
      const winner = await db.prepare("SELECT user_id,referral_code,account_email_hash,created_at FROM referral_profiles WHERE user_id=?").bind(user.userId).first<ProfileRow>();
      if (winner) return winner;
      if (attempt === 7) throw error;
    }
  }
  throw new StudyPersistenceError("We couldn't create your invite link.", 503);
}

async function hasExistingAccountValue(db: D1DatabaseLike, userId: string) {
  const row = await db.prepare(`
    SELECT
      EXISTS(SELECT 1 FROM study_sets WHERE user_id=? LIMIT 1) saved_sets,
      EXISTS(SELECT 1 FROM lectures WHERE user_id=? LIMIT 1) lectures,
      EXISTS(SELECT 1 FROM quiz_attempts WHERE user_id=? LIMIT 1) quizzes,
      EXISTS(SELECT 1 FROM flashcard_review_events WHERE user_id=? LIMIT 1) reviews,
      EXISTS(SELECT 1 FROM adaptive_answer_events WHERE user_id=? LIMIT 1) adaptive,
      EXISTS(SELECT 1 FROM usage_events WHERE user_id=? LIMIT 1) generations,
      EXISTS(SELECT 1 FROM transcription_usage_events WHERE user_id=? LIMIT 1) transcriptions
  `).bind(userId, userId, userId, userId, userId, userId, userId).first<Record<string, number>>();
  return Boolean(row && Object.values(row).some(Number));
}

export async function recordReferralAnalytics(db: D1DatabaseLike, input: { actorKey: string; userId?: string | null; referralId?: string | null; eventName: "referral_page_viewed" | "referral_link_copied" | "referral_link_shared" | "referral_signup" | "referral_qualified" | "referral_reward_granted"; dedupeKey: string }, now = Date.now()) {
  await db.prepare(`INSERT OR IGNORE INTO referral_analytics_events (id,actor_key,user_id,referral_id,event_name,dedupe_key,created_at) VALUES (?,?,?,?,?,?,?)`)
    .bind(crypto.randomUUID(), input.actorKey, input.userId ?? null, input.referralId ?? null, input.eventName, input.dedupeKey, now).run();
  try {
    const [{ trackServerEvent }, usage] = await Promise.all([import("./productAnalyticsPersistence.ts"), import("./usagePersistence.ts")]);
    const actor = input.userId ? usage.actorForUser(input.userId, await usage.resolveAuthenticatedPlan(db, input.userId, now)) : { actorKey: input.actorKey, userId: null, guestId: null, plan: "guest" as const };
    const eventName = input.eventName === "referral_page_viewed" ? "referral_visit" : input.eventName;
    await trackServerEvent(db, actor, eventName, {}, { dedupeKey: `referral:${input.dedupeKey}`, occurredAt: now });
  } catch { /* Referral attribution and rewards never depend on analytics. */ }
}

export async function attachReferralFromRequest(db: D1DatabaseLike, user: Pick<ChatGPTUser, "userId" | "email">, request: Request, now = Date.now()) {
  const cookie = parseReferralCookie(request, now);
  if (!cookie) return { attached: false, clearCookie: Boolean(readCookie(request, REFERRAL_COOKIE)) };
  const existing = await db.prepare("SELECT id,referrer_user_id,referred_user_id,referral_code,status,attributed_at,expires_at,qualified_at,rewarded_at,referrer_reward_amount,referred_reward_amount FROM referrals WHERE referred_user_id=?").bind(user.userId).first<ReferralRow>();
  if (existing) return { attached: false, clearCookie: true, referral: existing };
  await enforceReferralRateLimit(db, `user:${user.userId}`, "attribution", REFERRAL_CONFIG.attributionAttemptsPerHour, now);
  const profile = await publicReferralProfile(db, cookie.code);
  if (!profile || profile.user_id === user.userId || profile.account_email_hash === await emailHash(user.email) || await hasExistingAccountValue(db, user.userId)) {
    return { attached: false, clearCookie: true };
  }
  const referralId = crypto.randomUUID();
  const expiresAt = cookie.attributedAt + REFERRAL_CONFIG.attributionDays * DAY_MS;
  try {
    await db.prepare(`INSERT INTO referrals (id,referrer_user_id,referred_user_id,referral_code,status,attributed_at,expires_at,referrer_reward_amount,referred_reward_amount,created_at,updated_at) VALUES (?,?,?,?,'pending',?,?,0,0,?,?)`)
      .bind(referralId, profile.user_id, user.userId, cookie.code, cookie.attributedAt, expiresAt, now, now).run();
    await recordReferralAnalytics(db, { actorKey: `user:${user.userId}`, userId: user.userId, referralId, eventName: "referral_signup", dedupeKey: `signup:${user.userId}` }, now);
    return { attached: true, clearCookie: true, referralId };
  } catch {
    const winner = await db.prepare("SELECT id FROM referrals WHERE referred_user_id=?").bind(user.userId).first<{ id: string }>();
    return { attached: false, clearCookie: true, referralId: winner?.id };
  }
}

export async function qualifyReferralAfterFirstValue(db: D1DatabaseLike, referredUserId: string, now = Date.now()) {
  const referral = await db.prepare(`SELECT id,referrer_user_id,referred_user_id,referral_code,status,attributed_at,expires_at,qualified_at,rewarded_at,referrer_reward_amount,referred_reward_amount FROM referrals WHERE referred_user_id=? AND status='pending' AND expires_at>=? LIMIT 1`)
    .bind(referredUserId, now).first<ReferralRow>();
  if (!referral) return { qualified: false, rewarded: false };
  await enforceReferralRateLimit(db, `user:${referredUserId}`, "qualification", REFERRAL_CONFIG.qualificationAttemptsPerHour, now);
  const token = crypto.randomUUID();
  const guard = crypto.randomUUID();
  const month = utcReferralMonth(now);
  const reward = REFERRAL_CONFIG.rewardCredits;
  await db.batch([
    db.prepare("UPDATE referrals SET status='qualified',qualified_at=?,reward_token=?,updated_at=? WHERE id=? AND status='pending' AND expires_at>=?").bind(now, token, now, referral.id, now),
    db.prepare("INSERT INTO referral_operation_guards (id,qualification_allowed,referrer_reward_allowed) VALUES (?,CASE WHEN changes()=1 THEN 1 ELSE 0 END,0)").bind(guard),
    db.prepare(`INSERT INTO referral_monthly_rewards (id,user_id,usage_month,reward_count,created_at,updated_at) SELECT ?,?,?,1,?,? WHERE (SELECT qualification_allowed FROM referral_operation_guards WHERE id=?)=1 ON CONFLICT(user_id,usage_month) DO UPDATE SET reward_count=reward_count+1,updated_at=excluded.updated_at WHERE reward_count < ?`)
      .bind(`${referral.referrer_user_id}:${month}`, referral.referrer_user_id, month, now, now, guard, REFERRAL_CONFIG.maxReferrerRewardsPerUtcMonth),
    db.prepare("UPDATE referral_operation_guards SET referrer_reward_allowed=CASE WHEN changes()=1 THEN 1 ELSE 0 END WHERE id=?").bind(guard),
    db.prepare(`UPDATE referrals SET status='rewarded',rewarded_at=?,referrer_reward_amount=CASE WHEN (SELECT referrer_reward_allowed FROM referral_operation_guards WHERE id=?)=1 THEN ? ELSE 0 END,referred_reward_amount=?,updated_at=? WHERE id=? AND reward_token=? AND (SELECT qualification_allowed FROM referral_operation_guards WHERE id=?)=1`)
      .bind(now, guard, reward, reward, now, referral.id, token, guard),
    db.prepare(`INSERT OR IGNORE INTO usage_credit_ledger (id,user_id,source,referral_id,reward_role,amount,remaining_amount,reserved_amount,created_at,updated_at) SELECT ? ,referred_user_id,'referral',id,'referred',referred_reward_amount,referred_reward_amount,0,?,? FROM referrals WHERE id=? AND reward_token=? AND status='rewarded'`)
      .bind(`referral:${referral.id}:referred`, now, now, referral.id, token),
    db.prepare(`INSERT OR IGNORE INTO usage_credit_ledger (id,user_id,source,referral_id,reward_role,amount,remaining_amount,reserved_amount,created_at,updated_at) SELECT ?,referrer_user_id,'referral',id,'referrer',referrer_reward_amount,referrer_reward_amount,0,?,? FROM referrals WHERE id=? AND reward_token=? AND status='rewarded' AND referrer_reward_amount>0`)
      .bind(`referral:${referral.id}:referrer`, now, now, referral.id, token),
    db.prepare(`INSERT OR IGNORE INTO in_app_notifications (id,user_id,type,title,body,action_label,action_href,dedupe_key,created_at,expires_at) SELECT ?,referred_user_id,'referral_reward','You earned 5 Buddy AI credits','Your first saved study set unlocked 5 bonus AI generations.','View invites','/invite',?, ?, ? FROM referrals WHERE id=? AND reward_token=? AND status='rewarded'`)
      .bind(crypto.randomUUID(), `referral:${referral.id}:referred:notice`, now, now + 365 * DAY_MS, referral.id, token),
    db.prepare(`INSERT OR IGNORE INTO in_app_notifications (id,user_id,type,title,body,action_label,action_href,dedupe_key,created_at,expires_at) SELECT ?,referrer_user_id,'referral_reward','A friend earned you 5 credits','A friend reached their first study milestone. Your bonus credits are ready.','View invites','/invite',?, ?, ? FROM referrals WHERE id=? AND reward_token=? AND status='rewarded' AND referrer_reward_amount>0`)
      .bind(crypto.randomUUID(), `referral:${referral.id}:referrer:notice`, now, now + 365 * DAY_MS, referral.id, token),
    db.prepare(`INSERT OR IGNORE INTO referral_analytics_events (id,actor_key,user_id,referral_id,event_name,dedupe_key,created_at) SELECT ?,'user:'||referred_user_id,referred_user_id,id,'referral_qualified',?,? FROM referrals WHERE id=? AND reward_token=? AND status='rewarded'`)
      .bind(crypto.randomUUID(), `qualified:${referral.id}`, now, referral.id, token),
    db.prepare(`INSERT OR IGNORE INTO referral_analytics_events (id,actor_key,user_id,referral_id,event_name,dedupe_key,created_at) SELECT ?,'user:'||referred_user_id,referred_user_id,id,'referral_reward_granted',?,? FROM referrals WHERE id=? AND reward_token=? AND status='rewarded'`)
      .bind(crypto.randomUUID(), `reward:${referral.id}`, now, referral.id, token),
    db.prepare("DELETE FROM referral_operation_guards WHERE id=?").bind(guard),
  ]);
  const saved = await db.prepare("SELECT status,referrer_reward_amount,referred_reward_amount FROM referrals WHERE id=?").bind(referral.id).first<{ status: string; referrer_reward_amount: number; referred_reward_amount: number }>();
  if (saved?.status === "rewarded") {
    await recordReferralAnalytics(db, { actorKey: `user:${referredUserId}`, userId: referredUserId, referralId: referral.id, eventName: "referral_qualified", dedupeKey: `qualified:${referral.id}` }, now);
    await recordReferralAnalytics(db, { actorKey: `user:${referredUserId}`, userId: referredUserId, referralId: referral.id, eventName: "referral_reward_granted", dedupeKey: `reward:${referral.id}` }, now);
    try {
      const [{ trackServerEvent }, usage] = await Promise.all([import("./productAnalyticsPersistence.ts"), import("./usagePersistence.ts")]);
      const actor = usage.actorForUser(referredUserId, await usage.resolveAuthenticatedPlan(db, referredUserId, now));
      await trackServerEvent(db, actor, "referral_first_value", {}, { dedupeKey: `referral:${referral.id}:first-value`, occurredAt: now });
    } catch { /* Referral qualification remains authoritative. */ }
  }
  return { qualified: saved?.status === "rewarded", rewarded: saved?.status === "rewarded", referrerReward: Number(saved?.referrer_reward_amount ?? 0), referredReward: Number(saved?.referred_reward_amount ?? 0) };
}

export async function getReferralSummary(db: D1DatabaseLike, user: Pick<ChatGPTUser, "userId" | "email">, now = Date.now()): Promise<ReferralSummary> {
  const profile = await ensureReferralProfile(db, user, now);
  await db.prepare("UPDATE referrals SET status='rejected',rejection_reason='expired',updated_at=? WHERE referrer_user_id=? AND status='pending' AND expires_at<?").bind(now, user.userId, now).run();
  const [totals, balance, monthly, recent] = await Promise.all([
    db.prepare(`SELECT COUNT(*) friends_joined,SUM(CASE WHEN status IN ('qualified','rewarded') THEN 1 ELSE 0 END) qualified_friends,COALESCE(SUM(referrer_reward_amount),0) rewards_earned FROM referrals WHERE referrer_user_id=?`).bind(user.userId).first<{ friends_joined: number; qualified_friends: number; rewards_earned: number }>(),
    db.prepare("SELECT COALESCE(SUM(remaining_amount-reserved_amount),0) balance FROM usage_credit_ledger WHERE user_id=?").bind(user.userId).first<{ balance: number }>(),
    db.prepare("SELECT reward_count FROM referral_monthly_rewards WHERE user_id=? AND usage_month=?").bind(user.userId, utcReferralMonth(now)).first<{ reward_count: number }>(),
    db.prepare(`SELECT id,status,created_at,rewarded_at,referrer_reward_amount FROM referrals WHERE referrer_user_id=? ORDER BY created_at DESC LIMIT 20`).bind(user.userId).all<{ id: string; status: string; created_at: number; rewarded_at: number | null; referrer_reward_amount: number }>(),
  ]);
  return {
    referralCode: profile.referral_code,
    referralPath: `/invite/${profile.referral_code}`,
    friendsJoined: Number(totals?.friends_joined ?? 0),
    qualifiedFriends: Number(totals?.qualified_friends ?? 0),
    rewardsEarned: Number(totals?.rewards_earned ?? 0),
    bonusCreditsAvailable: Number(balance?.balance ?? 0),
    monthlyRewards: Number(monthly?.reward_count ?? 0),
    monthlyRewardCap: REFERRAL_CONFIG.maxReferrerRewardsPerUtcMonth,
    rewardCreditsPerPerson: REFERRAL_CONFIG.rewardCredits,
    recent: recent.results.map((item) => ({ id: item.id, status: item.status === "rewarded" && item.referrer_reward_amount > 0 ? "reward_earned" : item.status === "rejected" || item.status === "rewarded" ? "ineligible" : "pending", joinedAt: item.created_at, rewardedAt: item.rewarded_at })),
  };
}
