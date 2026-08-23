import Link from "next/link";

export default function NotFound() {
  return (
    <main className="app-shell recovery-shell">
      <section className="recovery-card">
        <span aria-hidden="true">?</span>
        <h1>This page could not be found.</h1>
        <p>The link may be outdated, or the saved item may have been deleted. Your other Buddy AI data is safe.</p>
        <div><Link prefetch={false} className="primary-button link-button" href="/dashboard">Open Dashboard</Link><Link prefetch={false} className="secondary-button link-button" href="/">New Study</Link></div>
      </section>
    </main>
  );
}
