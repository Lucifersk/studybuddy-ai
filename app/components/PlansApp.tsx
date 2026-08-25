"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { ChatGPTUser } from "../chatgpt-auth";
import type { PlanOverview } from "../services/planPersistence";
import { loadPlanOverview } from "../services/planClient";
import type { UpgradeSource } from "../services/billingPersistence";
import { PLAN_LIMITS } from "../utils/planConfig";
import type { BillingInterval, PublicPricing } from "../utils/pricingConfig";
import { trackProductEvent } from "../utils/productAnalytics";
import { AppHeader } from "./AppHeader";

type BillingAccount = { plan: "free" | "pro"; status: string; billingInterval: BillingInterval | null; cancelAtPeriodEnd: boolean; currentPeriodEnd: string | null; canManage: boolean };
type Props = { user: ChatGPTUser | null; signInPath: string; signOutPath: string; pricing: PublicPricing; initialInterval?: BillingInterval; upgradeSource?: UpgradeSource; returnTo?: string; checkoutCanceled?: boolean; portalReturned?: boolean; resumeCheckout?: boolean };

function minutes(seconds: number) { return Math.ceil(seconds / 60); }
function resetDate(value: string) { return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(new Date(value)); }

const comparison = [
  ["Study tools", "Flashcards, quizzes, saved sets", "Everything in Free"],
  ["AI generations", `${PLAN_LIMITS.free.aiGenerationsPerDay} / day`, `${PLAN_LIMITS.pro.aiGenerationsPerDay} / day`],
  ["Ask Buddy", `${PLAN_LIMITS.free.lectureChatMessagesPerDay} replies / day`, `${PLAN_LIMITS.pro.lectureChatMessagesPerDay} replies / day`],
  ["Lecture tools", `${PLAN_LIMITS.free.maxLectureMinutes}-min lectures`, `${PLAN_LIMITS.pro.maxLectureMinutes}-min lectures`],
  ["Transcription", `${PLAN_LIMITS.free.transcriptionMinutesPerMonth} min / month`, `${PLAN_LIMITS.pro.transcriptionMinutesPerMonth.toLocaleString()} min / month`],
  ["PDF / OCR", `${PLAN_LIMITS.free.maxPdfPages} / ${PLAN_LIMITS.free.maxOcrPagesPerPdf} pages`, `${PLAN_LIMITS.pro.maxPdfPages} / ${PLAN_LIMITS.pro.maxOcrPagesPerPdf} pages`],
  ["Adaptive Practice", `${PLAN_LIMITS.free.adaptiveSessionsPerDay} sessions / day`, `${PLAN_LIMITS.pro.adaptiveSessionsPerDay} sessions / day`],
  ["Personalized learning", "Core analytics + basic plan", "Deeper insights + personalization"],
] as const;

function UsageRow({ label, used, limit, suffix, reset }: { label: string; used: number; limit: number; suffix: string; reset?: string }) {
  const percentage = Math.min(100, limit ? Math.round(used / limit * 100) : 0);
  return <div className="plan-usage-row"><div><span>{label}</span><b>{used.toLocaleString()} / {limit.toLocaleString()} {suffix}</b></div><div className="plan-usage-track" role="progressbar" aria-label={`${label}: ${used} of ${limit} ${suffix} used`} aria-valuemin={0} aria-valuemax={limit} aria-valuenow={Math.min(used, limit)}><span style={{ width: `${percentage}%` }} /></div>{reset && <small>Resets {reset}</small>}</div>;
}

function signInForUpgrade(interval: BillingInterval, source: UpgradeSource, returnTo: string) {
  const query = new URLSearchParams({ billing: interval, source, returnTo, checkout: "resume" });
  return `/signin-with-chatgpt?return_to=${encodeURIComponent(`/pricing?${query}`)}`;
}

export function PlansApp({ user, signInPath, signOutPath, pricing, initialInterval = "monthly", upgradeSource = "pricing_page", returnTo = "/dashboard", checkoutCanceled = false, portalReturned = false, resumeCheckout = false }: Props) {
  const [overview, setOverview] = useState<PlanOverview | null>(null);
  const [billing, setBilling] = useState<BillingAccount | null>(null);
  const [interval, setInterval] = useState<BillingInterval>(initialInterval);
  const [checkoutState, setCheckoutState] = useState<"idle" | "checkout" | "portal">("idle");
  const [checkoutError, setCheckoutError] = useState("");
  const requestId = useRef<string | null>(null);
  const resumed = useRef(false);
  const startCheckoutRef = useRef<() => Promise<void>>(async () => undefined);

  useEffect(() => {
    let active = true;
    void loadPlanOverview().then((value) => { if (active) setOverview(value); }).catch(() => undefined);
    if (user) void fetch("/api/billing/status", { cache: "no-store" }).then((response) => response.ok ? response.json() : null).then((body) => { if (active && body?.account) setBilling(body.account); }).catch(() => undefined);
    trackProductEvent("pricing_viewed", { eventContext: "pricing_page" });
    if (portalReturned) trackProductEvent("checkout_returned", { eventContext: "billing_portal" });
    return () => { active = false; };
  }, [user, portalReturned]);

  const current = billing?.plan || overview?.plan.type;
  const selectedPrice = interval === "monthly" ? pricing.monthly : pricing.yearly;
  const priceCopy = selectedPrice ? `${selectedPrice.formatted} / ${interval === "monthly" ? "month" : "year"}` : "Pricing unavailable";
  const annualEquivalent = pricing.yearly ? pricing.yearly.amountMinor / 12 : null;
  const annualEquivalentText = annualEquivalent && pricing.yearly ? new Intl.NumberFormat("en-IN", { style: "currency", currency: pricing.yearly.currency, maximumFractionDigits: 0 }).format(annualEquivalent / 100) : null;

  async function startCheckout() {
    if (!user || !pricing.configured || checkoutState !== "idle") return;
    setCheckoutError(""); setCheckoutState("checkout"); requestId.current ||= crypto.randomUUID();
    trackProductEvent("upgrade_clicked", { plan: current === "pro" ? "pro" : "free", eventContext: upgradeSource === "account_page" ? "account_page" : "pricing_page" });
    try {
      const response = await fetch("/api/billing/checkout", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ billingInterval: interval, clientRequestId: requestId.current, source: upgradeSource, returnTo }) });
      const body = await response.json().catch(() => ({})) as { url?: string; message?: string };
      if (!response.ok || !body.url) throw new Error(body.message || "We couldn't open checkout right now. Please try again.");
      trackProductEvent("checkout_started", { plan: "free", eventContext: "pricing_page" }); window.location.assign(body.url);
    } catch (error) {
      requestId.current = null; setCheckoutError(error instanceof Error ? error.message : "We couldn't open checkout right now. Please try again."); setCheckoutState("idle");
    }
  }

  async function openPortal() {
    if (checkoutState !== "idle") return;
    setCheckoutError(""); setCheckoutState("portal");
    try {
      const response = await fetch("/api/billing/portal", { method: "POST" });
      const body = await response.json().catch(() => ({})) as { url?: string; message?: string };
      if (!response.ok || !body.url) throw new Error(body.message || "We couldn't open subscription management right now.");
      window.location.assign(body.url);
    } catch (error) { setCheckoutError(error instanceof Error ? error.message : "We couldn't open subscription management right now."); setCheckoutState("idle"); }
  }

  useEffect(() => { startCheckoutRef.current = startCheckout; });

  useEffect(() => {
    if (!resumeCheckout || !user || !pricing.configured || resumed.current) return;
    resumed.current = true;
    void startCheckoutRef.current();
  }, [resumeCheckout, user, pricing.configured]);

  const upgradeAction = (() => {
    if (current === "pro") return billing?.canManage ? <button className="primary-button plan-action" type="button" disabled={checkoutState !== "idle"} onClick={() => void openPortal()}>{checkoutState === "portal" ? "Opening secure portal…" : "Manage Subscription"}</button> : <span className="plan-current-label">Your current plan</span>;
    if (!pricing.configured) return <button className="primary-button plan-action" type="button" disabled>Checkout unavailable</button>;
    if (!user) return <Link className="primary-button plan-action" href={signInForUpgrade(interval, upgradeSource, returnTo)} onClick={() => trackProductEvent("upgrade_clicked", { plan: "guest", eventContext: "pricing_page" })}>Sign in to upgrade</Link>;
    return <button className="primary-button plan-action" type="button" disabled={checkoutState !== "idle"} onClick={() => void startCheckout()}>{checkoutState === "checkout" ? "Opening secure checkout…" : "Upgrade to Pro"}</button>;
  })();

  return <main className="app-shell plans-shell pricing-shell"><AppHeader user={user} signInPath={signInPath} signOutPath={signOutPath} />
    <section className="plans-hero pricing-hero"><span className="step-label">Simple pricing</span><h1>Study seriously without losing the Free essentials.</h1><p>Free includes Buddy AI’s complete learn → test → review loop. Pro gives frequent learners more capacity, longer lectures, and deeper personalization.</p>{overview && <span className={`account-plan-badge ${current}`}>{current === "pro" ? "Buddy AI Pro" : current === "free" ? "Free" : "Guest"} plan</span>}</section>
    {(checkoutCanceled || portalReturned) && <section className="billing-return-note" role="status"><b>{checkoutCanceled ? "Checkout closed" : "Billing details refreshed"}</b><p>{checkoutCanceled ? "No subscription change was made. Your Free tools and saved work are still available." : "Your current plan below comes from Buddy AI’s trusted subscription record."}</p></section>}
    {pricing.monthly && pricing.yearly && <fieldset className="billing-toggle"><legend>Billing frequency</legend><button type="button" aria-pressed={interval === "monthly"} onClick={() => { requestId.current = null; setInterval("monthly"); }}>Monthly</button><button type="button" aria-pressed={interval === "yearly"} onClick={() => { requestId.current = null; setInterval("yearly"); }}>Yearly{pricing.yearlySavingsPercent ? <small>Save {pricing.yearlySavingsPercent}%</small> : null}</button></fieldset>}
    <section className="plan-grid pricing-grid" aria-label="Buddy AI Free and Pro pricing">
      <article className={current === "free" ? "plan-card current" : "plan-card"}><div><span className="plan-kicker">Free</span><h2>For students getting started</h2></div><strong>Free <small>no payment required</small></strong><ul><li>Flashcards, quizzes, and saved study sets</li><li>{PLAN_LIMITS.free.aiGenerationsPerDay} AI generations per day</li><li>{PLAN_LIMITS.free.lectureChatMessagesPerDay} Ask Buddy replies per day</li><li>{PLAN_LIMITS.free.maxLectureMinutes}-minute lectures and {PLAN_LIMITS.free.transcriptionMinutesPerMonth} transcription min/month</li><li>Spaced repetition, core analytics, Study Plan, and exports</li><li>{PLAN_LIMITS.free.adaptiveSessionsPerDay} Adaptive Practice sessions per day</li></ul>{!user ? <Link className="secondary-button plan-action" href={signInPath}>Start Free</Link> : <span className="plan-current-label">{current === "free" ? "Your current plan" : "Included with Pro"}</span>}<small className="plan-note">Free keeps the complete learn → test → review loop.</small></article>
      <article className={current === "pro" ? "plan-card featured current" : "plan-card featured"}><div><span className="plan-kicker">Buddy AI Pro</span><h2>For serious daily study</h2></div><strong>{priceCopy} <small>{interval === "yearly" && selectedPrice ? "charged yearly" : "recurring billing"}</small></strong>{interval === "yearly" && selectedPrice && annualEquivalentText && <p className="plan-secondary-limit">About {annualEquivalentText}/month · {selectedPrice.formatted} charged yearly</p>}<ul><li>Everything in Free</li><li>{PLAN_LIMITS.pro.aiGenerationsPerDay} AI generations and {PLAN_LIMITS.pro.lectureChatMessagesPerDay} Ask Buddy replies per day</li><li>Lectures up to {PLAN_LIMITS.pro.maxLectureMinutes} minutes</li><li>{PLAN_LIMITS.pro.transcriptionMinutesPerMonth.toLocaleString()} transcription min/month</li><li>PDFs up to {PLAN_LIMITS.pro.maxPdfPages} pages · OCR up to {PLAN_LIMITS.pro.maxOcrPagesPerPdf}</li><li>{PLAN_LIMITS.pro.adaptiveSessionsPerDay} Adaptive sessions/day and deeper personalization</li></ul>{upgradeAction}<small className="plan-note">Secure checkout and subscription management are hosted by Stripe. Taxes, if applicable, are calculated by the provider.</small></article>
    </section>
    {!pricing.configured && <p className="billing-config-note" role="status">{pricing.configurationMessage}</p>}{checkoutError && <p className="billing-error" role="alert">{checkoutError}</p>}
    {overview && <section className="plan-account-card" aria-labelledby="your-plan-heading"><div className="plan-account-heading"><div><span className="step-label">Plan &amp; Billing</span><h2 id="your-plan-heading">{current === "pro" ? "Buddy AI Pro" : current === "free" ? "Free Plan" : "Guest"}</h2><p>{billing?.cancelAtPeriodEnd && billing.currentPeriodEnd ? `Cancellation scheduled. Pro access remains active until ${resetDate(billing.currentPeriodEnd)}.` : billing?.status === "past_due" ? "There’s a problem with your payment method. Your saved study material remains safe." : billing?.billingInterval ? `${billing.billingInterval === "monthly" ? "Monthly" : "Yearly"} billing · ${billing.status}` : current === "guest" ? "Session-only trial" : "Core study tools included"}</p></div>{current === "pro" && billing?.canManage && <button className="secondary-button" type="button" onClick={() => void openPortal()} disabled={checkoutState !== "idle"}>Manage Subscription</button>}</div><div className="plan-usage-grid"><UsageRow label="AI generations" used={overview.usage.ai.used} limit={overview.usage.ai.limit} suffix="today" /><UsageRow label="Ask Buddy replies" used={overview.usage.tutor.used} limit={overview.usage.tutor.limit} suffix="today" /><UsageRow label="Transcription" used={minutes(overview.usage.transcription.monthlyUsedSeconds)} limit={minutes(overview.usage.transcription.monthlyLimitSeconds)} suffix="min this month" reset={resetDate(overview.usage.transcription.monthlyResetAt)} /><UsageRow label="Adaptive sessions" used={overview.usage.adaptive.used} limit={overview.usage.adaptive.limit} suffix="today" /></div></section>}
    <section id="compare" className="plan-comparison" aria-labelledby="compare-heading"><div><span className="step-label">Compare</span><h2 id="compare-heading">Free vs Pro</h2><p>Both plans include the fundamentals. Pro adds capacity and learning depth.</p></div><div className="comparison-table" role="table" aria-label="Buddy AI Free and Pro comparison"><div className="comparison-row comparison-head" role="row"><span role="columnheader">Feature</span><b role="columnheader">Free</b><b role="columnheader">Pro</b></div>{comparison.map(([feature, free, pro]) => <div className="comparison-row" role="row" key={feature}><span role="cell">{feature}</span><b role="cell">{free}</b><b role="cell">{pro}</b></div>)}</div></section>
    <section className="pricing-faq" aria-labelledby="pricing-faq-heading"><div><span className="step-label">Questions</span><h2 id="pricing-faq-heading">Pricing FAQ</h2></div><details><summary>Does Free include flashcards and quizzes?</summary><p>Yes. Free includes flashcards, quizzes, saved study sets, reviews, exports, and basic learning insights within the published usage limits.</p></details><details><summary>What does Pro add?</summary><p>Pro adds higher AI and tutoring limits, longer lectures, more transcription and OCR capacity, more Adaptive Practice, and deeper personalization.</p></details><details><summary>How do I manage or cancel Pro?</summary><p>Manage Subscription opens Stripe’s secure billing portal. Available cancellation and payment-method options follow the portal configuration.</p></details><details><summary>What happens to my saved material if Pro ends?</summary><p>Your study sets, lectures, transcripts, quizzes, chats, plans, analytics, and mistakes stay in your account. Future AI usage follows Free limits after paid access ends.</p></details></section>
    {!user && <section className="guest-free-callout"><div><span className="step-label">Guest → Free</span><h2>Try the real learning loop first.</h2><p>Create a free account to save study sets, keep quiz history, use spaced repetition, and track learning progress.</p></div><Link className="primary-button link-button" href={signInPath}>Start Free</Link></section>}
  </main>;
}
