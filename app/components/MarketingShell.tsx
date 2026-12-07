import Link from "next/link";
import type { ReactNode } from "react";
import { chatGPTSignInPath } from "../chatgpt-auth";
import { BRANDING } from "../config/branding";

export function MarketingShell({ children, signedIn = false }: { children: ReactNode; signedIn?: boolean }) {
  const loginHref = signedIn ? "/dashboard" : chatGPTSignInPath("/dashboard");
  return (
    <main className="marketing-shell">
      <nav className="marketing-nav" aria-label="Main navigation">
        <Link prefetch={false} className="marketing-brand" href="/" aria-label={`${BRANDING.assistantName} home`}><span aria-hidden="true">{BRANDING.mark}</span>{BRANDING.assistantName}</Link>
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
        <div className="marketing-footer-feature">
          <span className="marketing-footer-kicker">Built for the next generation of learners</span>
          <Link prefetch={false} className="marketing-footer-wordmark" href="/" aria-label={`${BRANDING.assistantName} home`}>{BRANDING.assistantName}</Link>
          <div className="marketing-footer-creator"><span>{BRANDING.footerCreatorEyebrow}</span><strong>{BRANDING.founderName}</strong><p>Founder &amp; Developer · {BRANDING.productName}</p><small>{BRANDING.tagline}</small></div>
        </div>
        <div><b>Product</b><Link prefetch={false} href="/about">About Buddy AI</Link><Link prefetch={false} href="/features">Features</Link><Link prefetch={false} href="/study-tools">Study tools</Link><Link prefetch={false} href="/pricing">Pricing</Link></div>
        <div><b>Popular tools</b><Link prefetch={false} href="/pdf-to-flashcards">PDF to flashcards</Link><Link prefetch={false} href="/lecture-to-notes">Lecture to notes</Link><Link prefetch={false} href="/adaptive-practice">Adaptive practice</Link></div>
        <div className="marketing-footer-bottom"><span>© {new Date().getFullYear()} {BRANDING.productName}</span><small>Buddy AI can make mistakes. Check important facts against your source material.</small></div>
      </footer>
    </main>
  );
}
