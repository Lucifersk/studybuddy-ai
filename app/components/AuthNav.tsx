import type { ChatGPTUser } from "../chatgpt-auth";
import { trackProductEvent } from "../utils/productAnalytics";

type Props = {
  user: ChatGPTUser | null;
  signInPath: string;
  signOutPath: string;
  onAuthNavigate: () => void;
};

export function AuthNav({ user, signInPath, signOutPath, onAuthNavigate }: Props) {
  if (user) {
    return (
      <div className="topbar-actions">
        <a className="auth-account" href="/settings/profile" aria-label={`Edit profile for ${user.email}`} title="Edit your profile" onClick={onAuthNavigate}>
          <i aria-hidden="true" />
          <span><small>Profile</small><b>{user.fullName || user.email}</b></span>
        </a>
        <form method="post" action={signOutPath} onSubmit={onAuthNavigate}><button className="auth-link" type="submit">Log out</button></form>
      </div>
    );
  }

  return (
    <div className="topbar-actions">
      <span className="session-pill"><i /> Guest mode</span>
      <a className="auth-link" href={signInPath} onClick={onAuthNavigate}>Log in</a>
      <a className="auth-button" href={signInPath} onClick={() => { trackProductEvent("signup_started"); onAuthNavigate(); }}>Sign up</a>
    </div>
  );
}
