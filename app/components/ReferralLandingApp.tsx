"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { ChatGPTUser } from "../chatgpt-auth.ts";
import { AppHeader } from "./AppHeader.tsx";

type Props = { code: string; user: ChatGPTUser | null; signInPath: string; signOutPath: string };

export function ReferralLandingApp({ code, user, signInPath, signOutPath }: Props) {
  const [state, setState] = useState<"loading" | "ready" | "invalid">("loading");
  useEffect(() => {
    void fetch("/api/referrals/visit", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }) })
      .then((response) => setState(response.ok ? "ready" : "invalid"))
      .catch(() => setState("invalid"));
  }, [code]);
  return <main className="app-shell referral-landing-shell">
    <AppHeader user={user} signInPath={signInPath} signOutPath={signOutPath} />
    <section className="referral-landing-card" aria-live="polite">
      <span className="referral-gift" aria-hidden="true">✦</span>
      {state === "loading" ? <><span className="step-label">Checking invite</span><h1>Opening Buddy AI…</h1><p>We’re preparing your private study workspace.</p></> : state === "invalid" ? <><span className="step-label">Invite unavailable</span><h1>This invite link isn’t active</h1><p>You can still use Buddy AI to turn notes, PDFs and lectures into focused study material.</p><Link className="primary-button link-button" href="/">Explore Buddy AI</Link></> : <><span className="step-label">A friend invited you</span><h1>Study smarter with Buddy AI</h1><p>Turn your own notes, PDFs and lectures into flashcards, quizzes and a study plan. Save your first study set and both of you receive 5 bonus AI generations.</p><div className="referral-landing-actions"><a className="primary-button link-button" href={user ? "/invite" : signInPath}>{user ? "View your invite" : "Create free account"}</a><Link className="secondary-button link-button" href="/">See how it works</Link></div><small>Referral attribution lasts 30 days. Rewards unlock after real study value—not just a click or signup.</small></>}
    </section>
  </main>;
}
