import Link from "next/link";
import type { ReactNode } from "react";
import { chatGPTSignInPath } from "../chatgpt-auth";

export function MarketingShell({ children, signedIn = false }: { children: ReactNode; signedIn?: boolean }) {
  const loginHref = signedIn ? "/dashboard" : chatGPTSignInPath("/dashboard");
  return (
    <main className="marketing-shell">
      <nav className="marketing-nav" aria-label="Main navigation">
        <Link prefetch={false} className="marketing-brand" href="/" aria-label="Buddy AI home"><span aria-hidden="true">B</span>Buddy AI</Link>
        <div className="marketing-links">
          <Link prefetch={false} href="/features">Features</Link>
          <Link prefetch={false} href="/study-tools">Study Tools</Link>
          <Link prefetch={false} href="/pricing">Pricing</Link>
        </div>
        <div className="marketing-actions">
          <Link prefetch={false} className="marketing-login" href={loginHref}>{signedIn ? "Dashboard" : "Log in"}</Link>
          <Link prefetch={false} className="marketing-button small" href={signedIn ? "/dashboard" : "/start"} data-marketing-cta="start_free">{signedIn ? "Open Buddy" : "Start Free"}</Link>
        </div>
      </nav>
      {children}
      <footer className="marketing-footer">
        <div><Link prefetch={false} className="marketing-brand" href="/"><span aria-hidden="true">B</span>Buddy AI</Link><p>Turn your own study material into active recall.</p></div>
        <div><b>Product</b><Link prefetch={false} href="/features">Features</Link><Link prefetch={false} href="/study-tools">Study tools</Link><Link prefetch={false} href="/pricing">Pricing</Link></div>
        <div><b>Popular tools</b><Link prefetch={false} href="/pdf-to-flashcards">PDF to flashcards</Link><Link prefetch={false} href="/lecture-to-notes">Lecture to notes</Link><Link prefetch={false} href="/adaptive-practice">Adaptive practice</Link></div>
        <small>Buddy AI can make mistakes. Check important facts against your source material.</small>
      </footer>
    </main>
  );
}
