"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { ChatGPTUser } from "../chatgpt-auth";
import type { PlanOverview } from "../services/planPersistence";
import { loadPlanOverview } from "../services/planClient";
import { PLAN_LIMITS } from "../utils/planConfig";
import { trackProductEvent } from "../utils/productAnalytics";
import { AppHeader } from "./AppHeader";

type Props = { user: ChatGPTUser | null; signInPath: string; signOutPath: string };

function minutes(seconds: number) { return Math.ceil(seconds / 60); }
function resetDate(value: string) { return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(value)); }

const comparison = [
  ["Flashcards & quizzes", "Included", "Included"],
  ["Saved study sets & reviews", "Included", "Included"],
  ["AI generations", `${PLAN_LIMITS.free.aiGenerationsPerDay} / day`, `${PLAN_LIMITS.pro.aiGenerationsPerDay} / day`],
  ["Ask Buddy", `${PLAN_LIMITS.free.lectureChatMessagesPerDay} / day`, `${PLAN_LIMITS.pro.lectureChatMessagesPerDay} / day`],
  ["Lecture length", `${PLAN_LIMITS.free.maxLectureMinutes} min`, `${PLAN_LIMITS.pro.maxLectureMinutes} min`],
  ["Transcription", `${PLAN_LIMITS.free.transcriptionMinutesPerMonth} min / month`, `${PLAN_LIMITS.pro.transcriptionMinutesPerMonth.toLocaleString()} min / month`],
  ["PDF / OCR", `${PLAN_LIMITS.free.maxPdfPages} / ${PLAN_LIMITS.free.maxOcrPagesPerPdf} pages`, `${PLAN_LIMITS.pro.maxPdfPages} / ${PLAN_LIMITS.pro.maxOcrPagesPerPdf} pages`],
  ["Adaptive Practice", `${PLAN_LIMITS.free.adaptiveSessionsPerDay} sessions / day`, `${PLAN_LIMITS.pro.adaptiveSessionsPerDay} sessions / day`],
  ["Learning analytics", "Core insights", "Deeper insights"],
  ["Personalized study plan", "Basic", "Advanced personalization"],
] as const;

function UsageRow({ label, used, limit, suffix, reset }: { label: string; used: number; limit: number; suffix: string; reset?: string }) {
  const percentage = Math.min(100, limit ? Math.round(used / limit * 100) : 0);
  return <div className="plan-usage-row">
    <div><span>{label}</span><b>{used.toLocaleString()} / {limit.toLocaleString()} {suffix}</b></div>
    <div className="plan-usage-track" role="progressbar" aria-label={`${label}: ${used} of ${limit} ${suffix} used`} aria-valuemin={0} aria-valuemax={limit} aria-valuenow={Math.min(used, limit)}><span style={{ width: `${percentage}%` }} /></div>
    {reset && <small>Resets {reset}</small>}
  </div>;
}

export function PlansApp({ user, signInPath, signOutPath }: Props) {
  const [overview, setOverview] = useState<PlanOverview | null>(null);

  useEffect(() => {
    let active = true;
    void loadPlanOverview().then((value) => { if (active) setOverview(value); }).catch(() => undefined);
    trackProductEvent("plan_comparison_viewed", { eventContext: "plans_page" });
    return () => { active = false; };
  }, [user?.userId]);

  const current = overview?.plan.type;
  return (
    <main className="app-shell plans-shell">
      <AppHeader user={user} signInPath={signInPath} signOutPath={signOutPath} />
      <section className="plans-hero">
        <span className="step-label">Plans</span>
        <h1>More room to study, when you need it.</h1>
        <p>Free includes Buddy AI’s complete study loop. Pro adds higher capacity, longer lectures, more tutoring, and deeper personalization—always with clear fair-use limits.</p>
        {overview && <span className={`account-plan-badge ${current}`}>{overview.plan.label} plan</span>}
      </section>

      {overview && <section className="plan-account-card" aria-labelledby="your-plan-heading">
        <div className="plan-account-heading"><div><span className="step-label">Your Plan</span><h2 id="your-plan-heading">{overview.plan.label}</h2><p>{current === "guest" ? "Session-only trial. Create a free account to keep your work." : current === "pro" ? `${overview.plan.status === "canceled" ? "Canceled · access continues" : "Active"}${overview.plan.accessUntil ? ` until ${resetDate(overview.plan.accessUntil)}` : ""}` : "Active · core study tools included"}</p></div>{current === "guest" && <Link className="primary-button link-button" href={signInPath}>Create free account</Link>}{current === "free" && <a className="primary-button link-button" href="#compare" onClick={() => trackProductEvent("upgrade_cta_clicked", { plan: "free", eventContext: "plans_page" })}>See Pro benefits</a>}</div>
        <div className="plan-usage-grid">
          <UsageRow label="AI generations" used={overview.usage.ai.used} limit={overview.usage.ai.limit} suffix="today" />
          <UsageRow label="Ask Buddy replies" used={overview.usage.tutor.used} limit={overview.usage.tutor.limit} suffix="today" />
          <UsageRow label="Transcription" used={minutes(overview.usage.transcription.monthlyUsedSeconds)} limit={minutes(overview.usage.transcription.monthlyLimitSeconds)} suffix="min this month" reset={resetDate(overview.usage.transcription.monthlyResetAt)} />
          <UsageRow label="Adaptive sessions" used={overview.usage.adaptive.used} limit={overview.usage.adaptive.limit} suffix="today" />
        </div>
      </section>}

      <section className="plan-grid" aria-label="Buddy AI plans">
        <article className={current === "free" ? "plan-card current" : "plan-card"}>
          <div><span className="plan-kicker">Free</span><h2>A real everyday study plan</h2></div>
          <strong>{PLAN_LIMITS.free.aiGenerationsPerDay} <small>AI generations / day</small></strong>
          <p className="plan-secondary-limit">{PLAN_LIMITS.free.lectureChatMessagesPerDay} Ask Buddy replies / day</p>
          <p className="plan-secondary-limit">{PLAN_LIMITS.free.transcriptionMinutesPerMonth} transcription min / month</p>
          <ul><li>Flashcards, quizzes, and saved study sets</li><li>{PLAN_LIMITS.free.maxLectureMinutes}-minute lectures</li><li>PDFs up to {PLAN_LIMITS.free.maxPdfPages} pages · OCR up to {PLAN_LIMITS.free.maxOcrPagesPerPdf}</li><li>Reviews, core analytics, Study Plan, and exports</li><li>{PLAN_LIMITS.free.adaptiveSessionsPerDay} Adaptive Practice sessions / day</li></ul>
          {!user ? <Link className="primary-button plan-action" href={signInPath}>Create free account</Link> : <span className="plan-current-label">{current === "free" ? "Your current plan" : "Included with Pro"}</span>}
          <small className="plan-note">Free keeps the complete learn → test → review loop.</small>
        </article>

        <article className={current === "pro" ? "plan-card featured current" : "plan-card featured"}>
          <div><span className="plan-kicker">Pro</span><h2>For serious daily study</h2></div>
          <strong>{PLAN_LIMITS.pro.aiGenerationsPerDay} <small>AI generations / day</small></strong>
          <p className="plan-secondary-limit">{PLAN_LIMITS.pro.lectureChatMessagesPerDay} Ask Buddy replies / day</p>
          <p className="plan-secondary-limit">{PLAN_LIMITS.pro.transcriptionMinutesPerMonth.toLocaleString()} transcription min / month</p>
          <ul><li>Everything in Free</li><li>{PLAN_LIMITS.pro.maxLectureMinutes}-minute lectures</li><li>PDFs up to {PLAN_LIMITS.pro.maxPdfPages} pages · OCR up to {PLAN_LIMITS.pro.maxOcrPagesPerPdf}</li><li>Deeper analytics and personalization</li><li>{PLAN_LIMITS.pro.adaptiveSessionsPerDay} Adaptive Practice sessions / day</li></ul>
          {current === "pro" ? <span className="plan-current-label">Your current plan</span> : <button className="primary-button plan-action" type="button" disabled>Pro availability coming next</button>}
          <small className="plan-note">Pricing and checkout arrive in Phase 4C. No payment details are collected here.</small>
        </article>
      </section>

      <section id="compare" className="plan-comparison" aria-labelledby="compare-heading">
        <div><span className="step-label">Compare</span><h2 id="compare-heading">Free vs Pro</h2><p>Both plans include the fundamentals. Pro gives frequent learners more capacity.</p></div>
        <div className="comparison-table" role="table" aria-label="Free and Pro feature comparison">
          <div className="comparison-row comparison-head" role="row"><span role="columnheader">Feature</span><b role="columnheader">Free</b><b role="columnheader">Pro</b></div>
          {comparison.map(([feature, free, pro]) => <div className="comparison-row" role="row" key={feature}><span role="cell">{feature}</span><b role="cell">{free}</b><b role="cell">{pro}</b></div>)}
        </div>
      </section>

      {!user && <section className="guest-free-callout"><div><span className="step-label">Guest → Free</span><h2>Keep everything you create.</h2><p>Create a free account to save study sets, keep quiz history, use spaced repetition, and track learning progress.</p></div><Link className="primary-button link-button" href={signInPath}>Create free account</Link></section>}
    </main>
  );
}
