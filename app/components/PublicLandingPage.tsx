import Link from "next/link";
import { MarketingAnalytics } from "./MarketingAnalytics";
import { MarketingShell } from "./MarketingShell";
import { PUBLIC_PAGES, type PublicPage } from "../utils/publicContent";
import { PUBLIC_ORIGIN } from "../utils/seo";

function JsonLd({ value }: { value: unknown }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(value).replaceAll("<", "\\u003c") }} />;
}

export function PublicLandingPage({ page }: { page: PublicPage }) {
  const isTool = !["features", "study-tools", "biology", "computer-science"].includes(page.key);
  const startHref = page.key.startsWith("lecture-") || page.key === "ai-tutor-for-lectures"
    ? `/lecture/new?source=${encodeURIComponent(page.source)}`
    : page.key === "adaptive-practice"
      ? `/adaptive?source=${encodeURIComponent(page.source)}`
      : `/start?start=${page.key.startsWith("pdf-") ? "pdf" : "notes"}&source=${encodeURIComponent(page.source)}`;
  return (
    <MarketingShell>
      <MarketingAnalytics pageKey={page.key} pageType={isTool ? "seo_tool" : "marketing"} />
      <JsonLd value={{ "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "Buddy AI", item: PUBLIC_ORIGIN }, { "@type": "ListItem", position: 2, name: page.title, item: `${PUBLIC_ORIGIN}${page.path}` }] }} />
      <JsonLd value={{ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: page.faqs.map((faq) => ({ "@type": "Question", name: faq.question, acceptedAnswer: { "@type": "Answer", text: faq.answer } })) }} />
      <section className="public-hero">
        <span className="public-eyebrow">✦ {page.eyebrow}</span>
        <h1>{page.title}</h1>
        <p>{page.intro}</p>
        <div className="public-cta-row"><Link prefetch={false} className="marketing-button" href={startHref} data-marketing-cta="start_free">Start Studying Free <span>→</span></Link><a className="marketing-button secondary" href="#how-it-works" data-marketing-cta="how_it_works">See How It Works</a></div>
        <small>Private by default · No credit card required to start</small>
      </section>
      <section className="public-proof-strip" aria-label="Who this is for"><b>Built for real course material</b><p>{page.audience}</p></section>
      <section className="public-section" id="how-it-works"><div className="section-heading"><span>How it works</span><h2>From source to active recall</h2></div><ol className="public-steps">{page.steps.map((step, index) => <li key={step}><b>{String(index + 1).padStart(2, "0")}</b><p>{step}</p></li>)}</ol></section>
      <section className="public-section split"><div><div className="section-heading"><span>What you can do</span><h2>Focused tools, not a content dump</h2></div><ul className="benefit-list">{page.benefits.map((benefit) => <li key={benefit}><span aria-hidden="true">✓</span>{benefit}</li>)}</ul></div><aside className="example-card"><span>Example workflow</span><p>{page.example}</p><Link prefetch={false} href={startHref} data-marketing-cta="try_example">Try this workflow →</Link></aside></section>
      <section className="public-section limitation-card"><span aria-hidden="true">i</span><div><b>Know the limits</b><p>{page.limitation}</p></div></section>
      <section className="public-section faq-section"><div className="section-heading"><span>Questions</span><h2>Useful details before you start</h2></div>{page.faqs.map((faq) => <details key={faq.question}><summary>{faq.question}</summary><p>{faq.answer}</p></details>)}</section>
      <section className="public-section related-section"><div className="section-heading"><span>Keep exploring</span><h2>Related Buddy AI tools</h2></div><div className="related-grid">{page.related.map((key) => { const related = PUBLIC_PAGES[key]; return <Link prefetch={false} key={key} href={related.path}><span>{related.eyebrow}</span><b>{related.title}</b><p>{related.description}</p><i>Explore →</i></Link>; })}</div></section>
      <section className="public-final-cta"><span>Ready when your material is</span><h2>Turn reading into practice.</h2><p>Start with notes, a PDF or a lecture. Save the useful parts and build a study loop around them.</p><Link prefetch={false} className="marketing-button light" href={startHref} data-marketing-cta="start_free_footer">Start Studying Free →</Link></section>
    </MarketingShell>
  );
}
