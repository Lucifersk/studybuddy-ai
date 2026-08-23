"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { ChatGPTUser } from "../chatgpt-auth";
import type { UsageSummary } from "../services/usageTypes";
import { loadUsageSummary } from "../utils/aiClient";
import { loadLectureChatUsage, loadTranscriptionUsage } from "../services/lectureClient";
import { AppHeader } from "./AppHeader";

type Props = { user: ChatGPTUser | null; signInPath: string; signOutPath: string };

export function PlansApp({ user, signInPath, signOutPath }: Props) {
  const [usage, setUsage] = useState<UsageSummary | null>(null);
  const [transcriptionUsage, setTranscriptionUsage] = useState<UsageSummary | null>(null);
  const [chatUsage, setChatUsage] = useState<UsageSummary | null>(null);

  useEffect(() => {
    let active = true;
    void loadUsageSummary().then((summary) => { if (active) setUsage(summary); }).catch(() => undefined);
    void loadTranscriptionUsage().then((summary) => { if (active) setTranscriptionUsage(summary); }).catch(() => undefined);
    void loadLectureChatUsage().then((summary) => { if (active) setChatUsage(summary); }).catch(() => undefined);
    return () => { active = false; };
  }, [user?.userId]);

  return (
    <main className="app-shell plans-shell">
      <AppHeader user={user} signInPath={signInPath} signOutPath={signOutPath} />
      <section className="plans-hero">
        <span className="step-label">Plans</span>
        <h1>Study consistently, at your pace.</h1>
        <p>AI generation, lecture transcription, and Ask Buddy replies have separate daily limits. Reviews, saved materials, quizzes, and exports do not use these quotas.</p>
        {usage && <div className="current-plan-pill">Current: <b>{usage.planLabel}</b> · {usage.remaining} AI generations{transcriptionUsage ? ` · ${transcriptionUsage.remaining} lecture transcriptions` : ""}{chatUsage ? ` · ${chatUsage.remaining} Ask Buddy replies` : ""} left today</div>}
      </section>

      <section className="plan-grid" aria-label="Buddy AI plans">
        <article className={usage?.plan !== "pro" ? "plan-card current" : "plan-card"}>
          <div><span className="plan-kicker">Free</span><h2>For everyday study</h2></div>
          <strong>10 <small>AI generations / day</small></strong>
          <p className="plan-secondary-limit">3 lecture transcriptions / day</p>
          <p className="plan-secondary-limit">20 Ask Buddy replies / day</p>
          <ul>
            <li>Flashcards and quizzes</li>
            <li>Large PDF and OCR support</li>
            <li>90-minute lecture recording and transcripts</li>
            <li>Saved study sets when signed in</li>
            <li>Daily reviews and Anki/CSV export</li>
          </ul>
          {!user ? <Link className="primary-button plan-action" href={signInPath}>Sign in for Free</Link> : <span className="plan-current-label">{usage?.plan === "free" ? "Your current plan" : "Included"}</span>}
          <small className="plan-note">Guests can try 3 AI generations and 1 lecture transcription per day before signing in.</small>
        </article>

        <article className={usage?.plan === "pro" ? "plan-card featured current" : "plan-card featured"}>
          <div><span className="plan-kicker">Pro</span><h2>For focused learners</h2></div>
          <strong>100 <small>AI generations / day</small></strong>
          <p className="plan-secondary-limit">20 lecture transcriptions / day</p>
          <p className="plan-secondary-limit">200 Ask Buddy replies / day</p>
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
