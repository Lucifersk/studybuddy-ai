import Link from "next/link";
import { getChatGPTUser } from "./chatgpt-auth";
import { MarketingAnalytics } from "./components/MarketingAnalytics";
import { MarketingShell } from "./components/MarketingShell";
import { PUBLIC_ORIGIN } from "./utils/seo";

export const dynamic = "force-dynamic";

export default async function Home() {
  const user = await getChatGPTUser();
  const startHref = user ? "/dashboard" : "/start?source=homepage";
  const softwareJsonLd = { "@context": "https://schema.org", "@type": "SoftwareApplication", name: "Buddy AI", applicationCategory: "EducationalApplication", operatingSystem: "Web", url: PUBLIC_ORIGIN, description: "Turn notes, PDFs and lectures into flashcards, quizzes and focused study sessions.", offers: { "@type": "Offer", price: "0", priceCurrency: "USD", description: "Free plan available" } };
  return (
    <MarketingShell signedIn={Boolean(user)}>
      <MarketingAnalytics pageKey="home" />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(softwareJsonLd).replaceAll("<", "\\u003c") }} />
      <section className="marketing-home-hero">
        <div className="home-hero-copy"><span className="public-eyebrow">✦ AI-powered study tools</span><h1><span className="home-headline-line">Turn your material</span>{" "}<span className="home-headline-line">into <em>active recall.</em></span></h1><p>Upload a PDF, paste notes or record a lecture. Buddy AI creates focused flashcards, quizzes and review sessions from what you are actually studying.</p><div className="public-cta-row"><Link prefetch={false} className="marketing-button" href={startHref} data-marketing-cta="start_free">{user ? "Open Your Dashboard" : "Start Studying Free"} <span>→</span></Link><a className="marketing-button secondary" href="#how-it-works" data-marketing-cta="how_it_works">See How It Works</a></div><small>Private by default · No credit card required to start</small></div>
        <div className="home-product-card" aria-label="Example Buddy AI workflow"><div className="product-card-top"><span><i aria-hidden="true">PDF</i>Cell Biology — Chapter 4</span><b>Ready</b></div><div className="product-card-title"><small>GENERATED FROM YOUR MATERIAL</small><h2>Study set ready</h2><p>18 flashcards · 10 quiz questions</p></div><div className="product-card-options"><span><i>01</i><b>Review key concepts</b><small>8 min</small></span><span><i>02</i><b>Take a focused quiz</b><small>6 min</small></span><span><i>03</i><b>Practise weak topics</b><small>Adaptive</small></span></div><div className="product-card-action">Start with due cards <span>→</span></div></div>
      </section>
      <section className="home-trust-row"><span>Made for focused study</span><b>PDFs</b><b>Notes</b><b>Lectures</b><b>Active recall</b><b>Spaced review</b></section>
      <section className="public-section home-problem"><div className="section-heading"><span>Less setup. More recall.</span><h2>Your material already contains the syllabus.</h2></div><p>Buddy AI helps you turn the parts that matter into questions, revisit mistakes and continue from a saved study space. It does not publish your notes or pretend AI output is always correct.</p></section>
      <section className="public-section" id="how-it-works"><div className="section-heading"><span>How it works</span><h2>One source. A complete study loop.</h2></div><ol className="public-steps home-steps"><li><b>01</b><h3>Add your material</h3><p>Paste notes, upload selected PDF pages or record a lecture.</p></li><li><b>02</b><h3>Create useful practice</h3><p>Choose flashcards, a quiz, lecture notes or adaptive questions.</p></li><li><b>03</b><h3>Return to what matters</h3><p>Review due cards, weak topics and mistakes from your dashboard.</p></li></ol></section>
      <section className="public-section"><div className="section-heading"><span>Popular workflows</span><h2>Start with the format you have</h2></div><div className="home-tool-grid"><Link prefetch={false} href="/pdf-to-flashcards"><span>PDF</span><h3>PDF to flashcards</h3><p>Select useful pages, including scanned material with OCR, and create a focused deck.</p><i>Explore tool →</i></Link><Link prefetch={false} href="/lecture-to-notes"><span>REC</span><h3>Lecture to notes</h3><p>Transcribe a class, review chapters and generate grounded study notes.</p><i>Explore tool →</i></Link><Link prefetch={false} href="/adaptive-practice"><span>↗</span><h3>Adaptive practice</h3><p>Answer targeted questions that respond to recent performance and weak topics.</p><i>Explore tool →</i></Link></div></section>
      <section className="public-section split home-privacy"><div><div className="section-heading"><span>Private workspace</span><h2>Your study material is not a public content feed.</h2></div><p>Saved study sets and history require your account. Public deck links are off by default, read-only and revocable when you explicitly choose to create one.</p><Link prefetch={false} href="/features">See all features →</Link></div><aside><b>Buddy AI can make mistakes</b><p>Check important definitions, calculations and exam-critical facts against your original source.</p></aside></section>
      <section className="public-final-cta"><span>Study the material you already trust</span><h2>Build your next study set.</h2><p>Start with a focused section. You can save, export and review the useful output.</p><Link prefetch={false} className="marketing-button light" href={startHref} data-marketing-cta="start_free_footer">{user ? "Open Dashboard" : "Start Studying Free"} →</Link></section>
    </MarketingShell>
  );
}
