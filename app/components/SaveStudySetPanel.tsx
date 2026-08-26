"use client";

import { useEffect, useRef, useState } from "react";
import { trackProductEvent } from "../utils/productAnalytics";

export type SaveState = "idle" | "saving" | "saved" | "error";

type Props = {
  isAuthenticated: boolean;
  signInPath: string;
  title: string;
  onTitleChange: (title: string) => void;
  onSave: () => void;
  onAuthNavigate: () => void;
  state: SaveState;
  message: string;
  onPromptShown?: () => void;
};

export function SaveStudySetPanel({ isAuthenticated, signInPath, title, onTitleChange, onSave, onAuthNavigate, state, message, onPromptShown }: Props) {
  const [guestDismissed, setGuestDismissed] = useState(false);
  const promptTracked = useRef(false);
  useEffect(() => { if (!isAuthenticated && !promptTracked.current) { promptTracked.current = true; onPromptShown?.(); } }, [isAuthenticated, onPromptShown]);
  if (!isAuthenticated) {
    if (guestDismissed) return <p className="guest-continue-note">You’re continuing as a guest. This result stays in this tab.</p>;
    return (
      <div className="save-panel guest-save-panel">
        <span><b>Save your progress</b><small>Create a free account to keep this set and continue later.</small></span>
        <a href={signInPath} onClick={() => { trackProductEvent("signup_started"); onAuthNavigate(); }}>Sign up to save</a>
        <button type="button" onClick={() => setGuestDismissed(true)}>Continue as guest</button>
      </div>
    );
  }

  return (
    <div className={`save-panel save-panel-${state}`} aria-live="polite">
      <label>
        <span>Study set title</span>
        <input value={title} maxLength={120} onChange={(event) => onTitleChange(event.target.value)} disabled={state === "saving" || state === "saved"} />
      </label>
      <button type="button" className="save-study-button" onClick={onSave} disabled={!title.trim() || state === "saving" || state === "saved"}>
        {state === "saving" ? "Saving…" : state === "saved" ? "✓ Saved" : "Save Study Set"}
      </button>
      {message && <p role={state === "error" ? "alert" : "status"}>{message}</p>}
    </div>
  );
}
