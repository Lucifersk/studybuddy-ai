import Link from "next/link";
import { MarketingShell } from "./components/MarketingShell";

export default function NotFound() {
  return <MarketingShell><section className="public-hero not-found-public"><span className="public-eyebrow">404 · Page unavailable</span><h1>That page is not here.</h1><p>The link may be outdated, mistyped or connected to something that is no longer available.</p><div className="public-cta-row"><Link className="marketing-button" href="/">Buddy AI Home</Link><Link className="marketing-button secondary" href="/study-tools">Explore Study Tools</Link></div></section></MarketingShell>;
}
