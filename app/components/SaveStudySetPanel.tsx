"use client";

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
};

export function SaveStudySetPanel({ isAuthenticated, signInPath, title, onTitleChange, onSave, onAuthNavigate, state, message }: Props) {
  if (!isAuthenticated) {
    return (
      <div className="save-panel guest-save-panel">
        <span>Keep this study set after this session.</span>
        <a href={signInPath} onClick={onAuthNavigate}>Sign in to save</a>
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
