/* eslint-disable @next/next/no-html-link-for-pages -- Recovery uses reliable full-page navigation. */
export default function NotFound() {
  return (
    <main className="app-shell recovery-shell">
      <section className="recovery-card">
        <span aria-hidden="true">?</span>
        <h1>This page could not be found.</h1>
        <p>The link may be outdated, or the saved item may have been deleted. Your other Buddy AI data is safe.</p>
        <div><a className="primary-button link-button" href="/dashboard">Open Dashboard</a><a className="secondary-button link-button" href="/">New Study</a></div>
      </section>
    </main>
  );
}
