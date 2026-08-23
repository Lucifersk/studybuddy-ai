"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { ChatGPTUser } from "../chatgpt-auth";
import type { UsageSummary } from "../services/usageTypes";
import { loadUsageSummary } from "../utils/aiClient";
import { AppHeader } from "./AppHeader";

type Props = { user: ChatGPTUser | null; signInPath: string; signOutPath: string };

export function PlansApp({ user, signInPath, signOutPath }: Props) {
  const [usage, setUsage] = useState<UsageSummary | null>(null);

  useEffect(() => {
    let active = true;
    void loadUsageSummary().then((summary) => { if (active) setUsage(summary); }).catch(() => undefined);
    return () => { active = false; };
  }, [user?.userId]);

  return (
    <main className="app-shell plans-shell">
      <AppHeader user={user} signInPath={signInPath} signOutPath={signOutPath} />
      <section className="plans-hero">
        <span className="step-label">Plans</span>
        <h1>Study consistently, at your pace.</h1>
        <p>Daily limits apply only to new AI generations. Reviews, saved study sets, quizzes, and exports stay available without using your AI quota.</p>
        {usage && <div className="current-plan-pill">Current: <b>{usage.planLabel}</b> · {usage.remaining} of {usage.limit} left today</div>}
      </section>

      <section className="plan-grid" aria-label="Buddy AI plans">
        <article className={usage?.plan !== "pro" ? "plan-card current" : "plan-card"}>
          <div><span className="plan-kicker">Free</span><h2>For everyday study</h2></div>
          <strong>10 <small>AI generations / day</small></strong>
          <ul>
            <li>Flashcards and quizzes</li>
            <li>Large PDF and OCR support</li>
            <li>Saved study sets when signed in</li>
            <li>Daily reviews and Anki/CSV export</li>
          </ul>
          {!user ? <Link className="primary-button plan-action" href={signInPath}>Sign in for Free</Link> : <span className="plan-current-label">{usage?.plan === "free" ? "Your current plan" : "Included"}</span>}
          <small className="plan-note">Guests can try 3 AI generations per day before signing in.</small>
        </article>

        <article className={usage?.plan === "pro" ? "plan-card featured current" : "plan-card featured"}>
          <div><span className="plan-kicker">Pro</span><h2>For focused learners</h2></div>
          <strong>100 <small>AI generations / day</small></strong>
          <ul>
            <li>Everything in Free</li>
            <li>Higher daily fair-use allowance</li>
            <li>More room for long PDF study sessions</li>
            <li>Subscription-ready account foundation</li>
          </ul>
          {usage?.plan === "pro" ? <span className="plan-current-label">Your current plan</span> : <button className="primary-button plan-action" type="button" disabled>Pro checkout coming later</button>}
          <small className="plan-note">No payment details are collected yet. Pro billing will be added in a future phase.</small>
        </article>
      </section>
    </main>
  );
}
