import type { ChatGPTUser } from "../chatgpt-auth";
import Link from "next/link";
import { AuthNav } from "./AuthNav";

type Props = {
  user: ChatGPTUser | null;
  signInPath: string;
  signOutPath: string;
  active?: "home" | "dashboard";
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
        <Link className="brand" href="/" onClick={onNavigate} aria-label="Buddy AI home">{brand}</Link>
      )}
      <div className="topbar-menu">
        {user && (
          <div className="primary-links">
            <Link className={active === "dashboard" ? "active" : ""} href="/dashboard" onClick={onNavigate} aria-current={active === "dashboard" ? "page" : undefined}>Dashboard</Link>
            <Link href="/?new=1" onClick={(event) => { if (onNewStudy) { event.preventDefault(); onNewStudy(); } else { onNavigate(); } }}>New Study</Link>
          </div>
        )}
        <Link className="plans-link" href="/plans" onClick={onNavigate}>Plans</Link>
        <AuthNav user={user} signInPath={signInPath} signOutPath={signOutPath} onAuthNavigate={onNavigate} />
      </div>
    </nav>
  );
}
