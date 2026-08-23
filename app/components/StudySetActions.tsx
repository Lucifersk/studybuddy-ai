"use client";

import { useEffect, useId, useRef, useState } from "react";
import { deleteStudySetRequest, PersistenceRequestError, renameStudySetRequest } from "../services/studyPersistenceClient";
import { deleteLectureRequest, updateLectureRequest } from "../services/lectureClient";

type Props = {
  studySetId: string;
  title: string;
  signInPath: string;
  onRenamed: (title: string, updatedAt: string) => void;
  onDeleted: () => void;
  variant?: "menu" | "buttons";
  resourceType?: "study-set" | "lecture";
};

const TITLE_LIMIT = 100;

export function StudySetActions({ studySetId, title, signInPath, onRenamed, onDeleted, variant = "menu", resourceType = "study-set" }: Props) {
  const [dialog, setDialog] = useState<"rename" | "delete" | null>(null);
  const [draft, setDraft] = useState(title);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const detailsRef = useRef<HTMLDetailsElement>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const node = dialogRef.current;
    if (dialog && node && !node.open) {
      node.showModal();
      if (dialog === "rename") window.setTimeout(() => { inputRef.current?.focus(); inputRef.current?.select(); }, 0);
    }
    if (!dialog && node?.open) node.close();
  }, [dialog]);

  function open(next: "rename" | "delete", trigger: HTMLElement) {
    triggerRef.current = variant === "menu" ? detailsRef.current?.querySelector("summary") ?? trigger : trigger;
    detailsRef.current?.removeAttribute("open");
    setDraft(title);
    setError("");
    setDialog(next);
  }

  function close() {
    if (busy) return;
    setDialog(null);
    window.setTimeout(() => triggerRef.current?.focus(), 0);
  }

  async function rename() {
    const clean = draft.trim();
    if (!clean) { setError("Enter a study-set title."); return; }
    if (clean.length > TITLE_LIMIT) { setError(`Keep the title to ${TITLE_LIMIT} characters or fewer.`); return; }
    if (clean === title) { close(); return; }
    setBusy(true); setError("");
    try {
      const saved = resourceType === "lecture" ? await updateLectureRequest(studySetId, { title: clean }) : await renameStudySetRequest(studySetId, clean);
      onRenamed(saved.title, new Date(saved.updatedAt).toISOString());
      setDialog(null);
      window.setTimeout(() => triggerRef.current?.focus(), 0);
    } catch (caught) {
      if (caught instanceof PersistenceRequestError && caught.status === 401) { window.location.assign(signInPath); return; }
      setError(caught instanceof PersistenceRequestError && caught.status === 404 ? "This study set no longer exists. Refresh your dashboard." : "We couldn't rename this study set. Please try again.");
    } finally { setBusy(false); }
  }

  async function remove() {
    setBusy(true); setError("");
    try {
      if (resourceType === "lecture") await deleteLectureRequest(studySetId); else await deleteStudySetRequest(studySetId);
      setDialog(null);
      onDeleted();
    } catch (caught) {
      if (caught instanceof PersistenceRequestError && caught.status === 401) { window.location.assign(signInPath); return; }
      setError(caught instanceof PersistenceRequestError && caught.status === 404 ? "This study set was already deleted. Refresh your dashboard." : "We couldn't delete this study set. Please try again.");
    } finally { setBusy(false); }
  }

  const actions = variant === "menu" ? (
    <details className="set-actions-menu" ref={detailsRef}>
      <summary ref={(node) => { triggerRef.current = node; }} aria-label={`Manage ${title}`}>•••</summary>
      <div className="set-actions-popover">
        <button type="button" onClick={(event) => open("rename", event.currentTarget)}>Rename</button>
        <button type="button" className="danger-text" onClick={(event) => open("delete", event.currentTarget)}>Delete</button>
      </div>
    </details>
  ) : (
    <div className="detail-management-actions">
      <button type="button" className="secondary-button" onClick={(event) => open("rename", event.currentTarget)}>Rename</button>
      <button type="button" className="danger-button" onClick={(event) => open("delete", event.currentTarget)}>Delete</button>
    </div>
  );

  return (
    <>
      {actions}
      <dialog
        ref={dialogRef}
        className="management-dialog"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        onCancel={(event) => { event.preventDefault(); close(); }}
        onClose={() => { if (dialog) setDialog(null); }}
      >
        {dialog === "rename" ? (
          <form onSubmit={(event) => { event.preventDefault(); void rename(); }}>
            <span className="dialog-icon rename" aria-hidden="true">Aa</span>
            <h2 id={titleId}>Rename {resourceType === "lecture" ? "lecture" : "study set"}</h2>
            <p id={descriptionId}>Choose a clear name you’ll recognize later.</p>
            <label className="rename-field"><span>{resourceType === "lecture" ? "Lecture" : "Study-set"} title</span><input ref={inputRef} value={draft} maxLength={TITLE_LIMIT} disabled={busy} onChange={(event) => { setDraft(event.target.value); setError(""); }} /><small>{draft.length} / {TITLE_LIMIT}</small></label>
            {error && <p className="dialog-error" role="alert">{error}</p>}
            <div className="dialog-actions"><button type="button" className="secondary-button" disabled={busy} onClick={close}>Cancel</button><button type="submit" className="primary-button" disabled={busy}>{busy ? "Saving…" : "Save name"}</button></div>
          </form>
        ) : dialog === "delete" ? (
          <form onSubmit={(event) => { event.preventDefault(); void remove(); }}>
            <span className="dialog-icon delete" aria-hidden="true">!</span>
            <h2 id={titleId}>Delete “{title}”?</h2>
            <p id={descriptionId}>{resourceType === "lecture" ? "This permanently removes the saved transcript." : "This permanently removes its saved flashcards, quiz, and complete study history."} This action cannot be undone.</p>
            {error && <p className="dialog-error" role="alert">{error}</p>}
            <div className="dialog-actions"><button type="button" className="secondary-button" disabled={busy} onClick={close}>Cancel</button><button type="submit" className="danger-button" disabled={busy}>{busy ? "Deleting…" : "Delete permanently"}</button></div>
          </form>
        ) : null}
      </dialog>
    </>
  );
}
