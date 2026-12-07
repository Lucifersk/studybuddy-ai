/* eslint-disable @next/next/no-html-link-for-pages -- Vinext production navigation needs full-page links. */
import type { ChatGPTUser } from "../chatgpt-auth";
import { AuthNav } from "./AuthNav";

type Props = {
  user: ChatGPTUser | null;
  signInPath: string;
  signOutPath: string;
  active?: "home" | "buddy" | "dashboard" | "progress" | "plan" | "mistakes" | "settings" | "invite";
  onBuddyNavigate?: () => void;
  onNewStudy?: () => void;
  onNavigate?: () => void;
};

export function AppHeader({ user, signInPath, signOutPath, active = "home", onNewStudy, onNavigate = () => undefined }: Props) {
  const brand = (
    <><span className="brand-mark" aria-hidden="true">B</span><span>Buddy <em>AI</em></span></>
  );

  return (
    <nav className="topbar" aria-label="Primary navigation">
      <a className="brand" href="/" onClick={onNavigate} aria-label="Buddy AI home">{brand}</a>
      <div className="topbar-menu">
        {user && (
          <>
            <div className="primary-links">
              <a className={active === "dashboard" ? "active" : ""} href="/dashboard" onClick={onNavigate} aria-current={active === "dashboard" ? "page" : undefined}>Dashboard</a>
              <a className={active === "progress" ? "active" : ""} href="/progress" onClick={onNavigate} aria-current={active === "progress" ? "page" : undefined}>Progress</a>
              <a className={active === "mistakes" ? "active" : ""} href="/mistakes" onClick={onNavigate} aria-current={active === "mistakes" ? "page" : undefined}>Mistakes</a>
              <a className={active === "plan" ? "active" : ""} href="/study-plan" onClick={onNavigate} aria-current={active === "plan" ? "page" : undefined}>Study Plan</a>
              <a className={active === "invite" ? "active" : ""} href="/invite" onClick={onNavigate} aria-current={active === "invite" ? "page" : undefined}>Invite</a>
              <a className={active === "settings" ? "active" : ""} href="/settings/notifications" onClick={onNavigate} aria-current={active === "settings" ? "page" : undefined}>Settings</a>
              <a href="/start?new=1" onClick={(event) => { if (onNewStudy) { event.preventDefault(); onNewStudy(); } else { onNavigate(); } }}>New Study</a>
            </div>
            <details className="mobile-nav">
              <summary aria-label="Open navigation menu">Menu</summary>
              <div>
                <a href="/dashboard" onClick={onNavigate} aria-current={active === "dashboard" ? "page" : undefined}>Dashboard</a>
                <a href="/review" onClick={onNavigate}>Review</a>
                <a href="/progress" onClick={onNavigate} aria-current={active === "progress" ? "page" : undefined}>Progress</a>
                <a href="/mistakes" onClick={onNavigate} aria-current={active === "mistakes" ? "page" : undefined}>Mistake Notebook</a>
                <a href="/study-plan" onClick={onNavigate} aria-current={active === "plan" ? "page" : undefined}>Study Plan</a>
                <a href="/invite" onClick={onNavigate} aria-current={active === "invite" ? "page" : undefined}>Invite friends</a>
                <a href="/settings/notifications" onClick={onNavigate} aria-current={active === "settings" ? "page" : undefined}>Notification Settings</a>
                <a href="/start?new=1" onClick={(event) => { if (onNewStudy) { event.preventDefault(); onNewStudy(); } else { onNavigate(); } }}>New Study</a>
                <a href="/pricing" onClick={onNavigate}>Pricing</a>
                <a href="/about" onClick={onNavigate}>About Buddy AI</a>
              </div>
            </details>
          </>
        )}
        {!user && <a className="plans-link" href="/start?new=1" onClick={onNavigate}>New Study</a>}
        <a className="plans-link" href="/pricing" onClick={onNavigate}>Pricing</a>
        <AuthNav user={user} signInPath={signInPath} signOutPath={signOutPath} onAuthNavigate={onNavigate} />
      </div>
    </nav>
  );
}
