"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import type { ChatGPTUser } from "../chatgpt-auth";
import { trackProductEvent } from "../utils/productAnalytics";
import { AppHeader } from "./AppHeader";

type Props = { user: ChatGPTUser; sessionId: string; returnTo: string; signOutPath: string };
type State = "confirming" | "active" | "unverified";

export function BillingSuccessApp({ user, sessionId, returnTo, signOutPath }: Props) {
  const [state, setState] = useState<State>("confirming");
  const [message, setMessage] = useState("We’re confirming your subscription with Stripe.");
  const [checking, setChecking] = useState(false);

  const verify = useCallback(async () => {
    setChecking(true);
    try {
      const response = await fetch(`/api/billing/status?session_id=${encodeURIComponent(sessionId)}`, { cache: "no-store" });
      const body = await response.json().catch(() => ({})) as { account?: { plan?: string }; verification?: { activated?: boolean; status?: string }; message?: string };
      if (response.ok && body.account?.plan === "pro" && body.verification?.activated) {
        setState("active"); setMessage("Your higher study limits are now available."); return true;
      }
      if (!response.ok && response.status !== 503) { setState("unverified"); setMessage(body.message || "This checkout could not be verified for your account."); return false; }
      setMessage("Stripe has not confirmed the subscription yet. Your current plan has not changed.");
      return false;
    } catch { setMessage("We couldn’t verify the subscription yet. Your current plan has not changed."); return false; }
    finally { setChecking(false); }
  }, [sessionId]);

  useEffect(() => {
    let active = true; const timers: number[] = [];
    trackProductEvent("checkout_returned", { eventContext: "checkout_return" });
    const run = async (attempt: number) => { if (!active) return; const done = await verify(); if (!done && active && attempt < 3) timers.push(window.setTimeout(() => void run(attempt + 1), 1500)); else if (!done && active) setState("unverified"); };
    void run(0);
    return () => { active = false; timers.forEach(window.clearTimeout); };
  }, [verify]);

  return <main className="app-shell billing-success-shell"><AppHeader user={user} signInPath="/pricing" signOutPath={signOutPath} /><section className={`billing-success-card ${state}`} aria-live="polite"><span className="billing-success-icon" aria-hidden="true">{state === "active" ? "✓" : state === "confirming" ? "…" : "i"}</span><span className="step-label">Secure checkout return</span><h1>{state === "active" ? "You’re on Buddy AI Pro" : state === "confirming" ? "Confirming your subscription" : "Subscription not confirmed yet"}</h1><p>{message}</p>{state === "active" ? <Link className="primary-button link-button" href={returnTo}>Continue Studying</Link> : <div className="billing-success-actions"><button className="primary-button" type="button" onClick={() => void verify()} disabled={checking}>{checking ? "Checking…" : "Check again"}</button><Link className="secondary-button link-button" href="/pricing">Back to Pricing</Link></div>}<small>Opening this page manually never grants Pro. Buddy AI activates Pro only after trusted Stripe verification.</small></section></main>;
}
