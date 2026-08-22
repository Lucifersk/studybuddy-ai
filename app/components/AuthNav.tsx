import type { ChatGPTUser } from "../chatgpt-auth";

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
        <span className="auth-account" aria-label={`Signed in as ${user.email}`} title={user.email}>
          <i aria-hidden="true" />
          <span><small>Account</small><b>{user.email}</b></span>
        </span>
        <a className="auth-link" href={signOutPath} onClick={onAuthNavigate}>Log out</a>
      </div>
    );
  }

  return (
    <div className="topbar-actions">
      <span className="session-pill"><i /> Guest mode</span>
      <a className="auth-link" href={signInPath} onClick={onAuthNavigate}>Log in</a>
      <a className="auth-button" href={signInPath} onClick={onAuthNavigate}>Sign up</a>
    </div>
  );
}
