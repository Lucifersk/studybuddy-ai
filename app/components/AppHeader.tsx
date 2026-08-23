import type { ChatGPTUser } from "../chatgpt-auth";
import Link from "next/link";
import { AuthNav } from "./AuthNav";

type Props = {
  user: ChatGPTUser | null;
  signInPath: string;
  signOutPath: string;
  active?: "home" | "dashboard" | "progress" | "plan" | "mistakes";
  onBrandClick?: () => void;
  onNewStudy?: () => void;
  onNavigate?: () => void;
};

export function AppHeader({ user, signInPath, signOutPath, active = "home", onBrandClick, onNewStudy, onNavigate = () => undefined }: Props) {
  const brand = (
    <><span className="brand-mark" aria-hidden="true">B</span><span>Buddy <em>AI</em></span></>
  );

  return (
    <nav className="topbar" aria-label="Primary navigation">
      {onBrandClick ? (
        <button className="brand" onClick={onBrandClick} aria-label="Buddy AI home">{brand}</button>
      ) : (
        <Link className="brand" href="/" prefetch={false} onClick={onNavigate} aria-label="Buddy AI home">{brand}</Link>
      )}
      <div className="topbar-menu">
        {user && (
          <>
            <div className="primary-links">
              <Link prefetch={false} className={active === "dashboard" ? "active" : ""} href="/dashboard" onClick={onNavigate} aria-current={active === "dashboard" ? "page" : undefined}>Dashboard</Link>
              <Link prefetch={false} className={active === "progress" ? "active" : ""} href="/progress" onClick={onNavigate} aria-current={active === "progress" ? "page" : undefined}>Progress</Link>
              <Link prefetch={false} className={active === "mistakes" ? "active" : ""} href="/mistakes" onClick={onNavigate} aria-current={active === "mistakes" ? "page" : undefined}>Mistakes</Link>
              <Link prefetch={false} className={active === "plan" ? "active" : ""} href="/study-plan" onClick={onNavigate} aria-current={active === "plan" ? "page" : undefined}>Study Plan</Link>
              <Link prefetch={false} href="/?new=1" onClick={(event) => { if (onNewStudy) { event.preventDefault(); onNewStudy(); } else { onNavigate(); } }}>New Study</Link>
            </div>
            <details className="mobile-nav">
              <summary aria-label="Open navigation menu">Menu</summary>
              <div>
                <Link prefetch={false} href="/dashboard" onClick={onNavigate} aria-current={active === "dashboard" ? "page" : undefined}>Dashboard</Link>
                <Link prefetch={false} href="/review" onClick={onNavigate}>Review</Link>
                <Link prefetch={false} href="/progress" onClick={onNavigate} aria-current={active === "progress" ? "page" : undefined}>Progress</Link>
                <Link prefetch={false} href="/mistakes" onClick={onNavigate} aria-current={active === "mistakes" ? "page" : undefined}>Mistake Notebook</Link>
                <Link prefetch={false} href="/study-plan" onClick={onNavigate} aria-current={active === "plan" ? "page" : undefined}>Study Plan</Link>
                <Link prefetch={false} href="/?new=1" onClick={(event) => { if (onNewStudy) { event.preventDefault(); onNewStudy(); } else { onNavigate(); } }}>New Study</Link>
                <Link prefetch={false} href="/plans" onClick={onNavigate}>Plans</Link>
              </div>
            </details>
          </>
        )}
        <Link className="plans-link" href="/plans" prefetch={false} onClick={onNavigate}>Plans</Link>
        <AuthNav user={user} signInPath={signInPath} signOutPath={signOutPath} onAuthNavigate={onNavigate} />
      </div>
    </nav>
  );
}
