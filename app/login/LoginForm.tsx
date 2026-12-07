"use client";

/* eslint-disable @next/next/no-html-link-for-pages -- Keep navigation reliable in vinext. */

import { createBrowserClient } from "@supabase/ssr";
import { useState, type FormEvent } from "react";
import { shouldOfferProfileSetup } from "../auth/profile-setup";

type Props = { returnTo: string; supabaseUrl: string; publishableKey: string; callbackError: boolean };

function authClient(url: string, key: string) {
  return url && key ? createBrowserClient(url, key) : null;
}

export function LoginForm({ returnTo, supabaseUrl, publishableKey, callbackError }: Props) {
  const configured = Boolean(supabaseUrl && publishableKey);
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(callbackError ? "Google sign-in could not be completed. Please try again." : "");

  async function signInWithGoogle() {
    const supabase = authClient(supabaseUrl, publishableKey);
    if (!supabase) return;
    setBusy(true);
    setMessage("");
    const redirectTo = new URL("/auth/callback", window.location.origin);
    redirectTo.searchParams.set("return_to", returnTo);
    const { error } = await supabase.auth.signInWithOAuth({ provider: "google", options: { redirectTo: redirectTo.toString() } });
    if (error) { setMessage(error.message); setBusy(false); }
  }

  async function sendCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const supabase = authClient(supabaseUrl, publishableKey);
    if (!supabase) return;
    setBusy(true);
    setMessage("");
    const redirectTo = new URL("/auth/callback", window.location.origin);
    redirectTo.searchParams.set("return_to", returnTo);
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: { shouldCreateUser: true, emailRedirectTo: redirectTo.toString() },
    });
    setBusy(false);
    if (error) { setMessage(error.message); return; }
    setSent(true);
    setMessage("Check your email for a six-digit code, then enter it here.");
  }

  async function verifyCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const supabase = authClient(supabaseUrl, publishableKey);
    if (!supabase) return;
    setBusy(true);
    setMessage("");
    const { data, error } = await supabase.auth.verifyOtp({ email: email.trim(), token: code.trim(), type: "email" });
    if (error) { setMessage(error.message); setBusy(false); return; }
    if (!shouldOfferProfileSetup(data.user)) {
      window.location.assign(returnTo);
      return;
    }
    const { error: promptError } = await supabase.auth.updateUser({ data: { profile_setup_prompted: true } });
    if (promptError) { window.location.assign(returnTo); return; }
    const setup = new URL("/settings/profile", window.location.origin);
    setup.searchParams.set("setup", "1");
    setup.searchParams.set("return_to", returnTo);
    window.location.assign(`${setup.pathname}${setup.search}`);
  }

  return (
    <main className="buddy-login-page">
      <div className="buddy-login-shell">
        <section className="buddy-login-intro" aria-label="About Buddy AI">
          <a className="buddy-login-brand" href="/" aria-label="Buddy AI home"><span className="buddy-login-brand-mark" aria-hidden="true">B</span><span>Buddy <em>AI</em></span></a>
          <div className="buddy-login-intro-copy">
            <span className="buddy-login-eyebrow"><span aria-hidden="true">✦</span> YOUR STUDY SPACE</span>
            <h1>Turn what you learn into what you remember.</h1>
            <p>Bring your notes, PDFs and lectures together. Ask questions, practise, and pick up right where you left off.</p>
            <div className="buddy-login-benefits" aria-label="What you can do">
              <div><span aria-hidden="true">01</span><p><b>Study your material</b><small>Make flashcards and quizzes from your own sources.</small></p></div>
              <div><span aria-hidden="true">02</span><p><b>Ask Buddy</b><small>Get help understanding a topic or a passage.</small></p></div>
              <div><span aria-hidden="true">03</span><p><b>Keep your progress</b><small>Return to your saved study sets and reviews.</small></p></div>
            </div>
          </div>
          <span className="buddy-login-intro-footer">A calmer place to make progress, one session at a time.</span>
        </section>

        <section className="buddy-login-form-side" aria-labelledby="login-heading">
          <div className="buddy-login-card">
            <div className="buddy-login-card-top"><span className="buddy-login-card-icon" aria-hidden="true">✦</span><span>YOUR ACCOUNT</span></div>
            <h2 id="login-heading">Welcome to Buddy AI</h2>
            <p className="buddy-login-subtitle">Sign in or create your free account to save your study space.</p>
            {!configured ? <p className="buddy-login-error" role="alert">Login is not configured yet. Add your Supabase project URL and publishable key to the server environment.</p> : null}
            <button type="button" className="buddy-login-google" onClick={() => void signInWithGoogle()} disabled={!configured || busy}><span className="buddy-login-google-mark" aria-hidden="true">G</span>Continue with Google</button>
            <div className="buddy-login-divider"><span>or continue with email</span></div>
            <form onSubmit={sent ? verifyCode : sendCode}>
              <label htmlFor="buddy-login-email">Email address</label>
              <input id="buddy-login-email" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} disabled={!configured || busy || sent} placeholder="you@example.com" />
              {sent ? <div className="buddy-login-code-field"><label htmlFor="buddy-login-code">Six-digit code</label><input id="buddy-login-code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={code} onChange={(event) => setCode(event.target.value)} disabled={busy} placeholder="000000" /></div> : null}
              <button type="submit" disabled={!configured || busy || (sent && !code.trim())}>{busy ? "Please wait…" : sent ? "Verify code" : "Send six-digit code"}<span aria-hidden="true">→</span></button>
            </form>
            {sent ? <button type="button" className="buddy-login-back" onClick={() => { setSent(false); setCode(""); setMessage(""); }} disabled={busy}>Use a different email</button> : null}
            {message ? <p className={sent && !callbackError && !message.toLowerCase().includes("error") ? "buddy-login-message" : "buddy-login-error"} role="status">{message}</p> : null}
            <div className="buddy-login-card-footer"><span>Your study space stays linked to your account.</span><a href="/">Back to home <span aria-hidden="true">↗</span></a></div>
          </div>
        </section>
      </div>
    </main>
  );
}
