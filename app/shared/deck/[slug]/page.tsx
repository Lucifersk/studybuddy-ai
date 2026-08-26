import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getD1Database } from "../../../../db/d1";
import { MarketingAnalytics } from "../../../components/MarketingAnalytics";
import { getPublicDeck } from "../../../services/publicSharePersistence";
import type { D1DatabaseLike } from "../../../services/studyPersistence";

export const runtime = "edge";
export const dynamic = "force-dynamic";
type Props = { params: Promise<{ slug: string }> };

async function deckOr404(slug: string) {
  try { return await getPublicDeck(getD1Database() as unknown as D1DatabaseLike, slug); }
  catch { notFound(); }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const deck = await deckOr404((await params).slug);
  const title = `${deck.title.slice(0, 80)} — public flashcards | Buddy AI`;
  const description = `Study ${deck.cards.length} read-only flashcards shared with Buddy AI.`;
  return { title, description, robots: { index: false, follow: false, nocache: true }, openGraph: { title, description, type: "website", images: [] }, twitter: { card: "summary", title, description, images: [] } };
}

export default async function PublicDeckPage({ params }: Props) {
  const deck = await deckOr404((await params).slug);
  return (
    <main className="shared-deck-shell">
      <MarketingAnalytics pageKey="public_deck" pageType="public_share" />
      <nav><Link className="marketing-brand" href="/"><span aria-hidden="true">B</span>Buddy AI</Link><Link href="/start?source=public_share" data-marketing-cta="create_own_deck">Create your own deck →</Link></nav>
      <header><span className="public-eyebrow">Read-only flashcard deck</span><h1>{deck.title}</h1><p>{deck.cards.length} cards · Shared with an unlisted link</p><small>No source file, creator profile or study history is included.</small></header>
      <section className="shared-card-list" aria-label="Flashcards">{deck.cards.map((card, index) => <details key={`${index}-${card.question}`}><summary><span>{String(index + 1).padStart(2, "0")}</span>{card.question}<i>Show answer</i></summary><div><b>Answer</b><p>{card.answer}</p></div></details>)}</section>
      <aside className="shared-deck-cta"><div><span>Made with Buddy AI</span><h2>Turn your own material into active recall.</h2><p>Upload a PDF, paste notes or record a lecture in a private study workspace.</p></div><Link className="marketing-button" href="/start?source=public_share" data-marketing-cta="create_own_deck">Start Studying Free →</Link></aside>
      <footer><Link href="/">Buddy AI</Link><span>This page is unlisted and not indexed. The owner can turn it off at any time.</span></footer>
    </main>
  );
}

