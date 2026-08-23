"use client";

/* eslint-disable @next/next/no-html-link-for-pages -- Recovery must work even when client routing failed. */
import { useEffect } from "react";

export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    // Keep diagnostics content-free: the digest identifies the failure without logging private study material.
    if (error.digest) console.error("Buddy AI view failed", { digest: error.digest });
  }, [error.digest]);

  return (
    <main className="app-shell recovery-shell">
      <section className="recovery-card" role="alert">
        <span aria-hidden="true">!</span>
        <h1>This page needs a quick retry.</h1>
        <p>Your saved study material is unchanged. Try this page again, or return home if the problem continues.</p>
        <div><button type="button" className="primary-button" onClick={reset}>Try Again</button><a className="secondary-button link-button" href="/">Buddy AI Home</a></div>
      </section>
    </main>
  );
}
