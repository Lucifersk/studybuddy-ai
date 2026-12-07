import Link from "next/link";
import { MarketingShell } from "../components/MarketingShell";
import { BRANDING } from "../config/branding";

export const metadata = {
  title: "About Buddy AI | StudyBuddy AI",
  description: "Meet Buddy AI and learn about the StudyBuddy AI vision, its founder, and how the learning product is developed.",
};

export default function AboutPage() {
  return (
    <MarketingShell>
      <section className="public-hero about-hero">
        <span className="public-eyebrow">About {BRANDING.assistantName}</span>
        <h1>A thoughtful study companion, built for learners.</h1>
        <p>{BRANDING.vision}</p>
        <small>{BRANDING.tagline}</small>
      </section>
      <section className="public-section about-card-grid" aria-label="About StudyBuddy AI">
        <article className="about-brand-card">
          <span>Founder &amp; creator</span>
          <h2>{BRANDING.founderName}</h2>
          <p>{BRANDING.founderName} is the founder and application developer behind {BRANDING.productName}.</p>
        </article>
        <article className="about-brand-card">
          <span>Product development</span>
          <h2>One workspace for learning</h2>
          <p>{BRANDING.development}</p>
        </article>
      </section>
      <section className="public-section about-credit-panel">
        <span className="brand-mark" aria-hidden="true">{BRANDING.mark}</span>
        <div><b>{BRANDING.productName}</b><p>{BRANDING.creatorCredit}</p><small>{BRANDING.tagline}</small></div>
        <Link className="secondary-button link-button" href="/features">Explore features →</Link>
      </section>
    </MarketingShell>
  );
}
