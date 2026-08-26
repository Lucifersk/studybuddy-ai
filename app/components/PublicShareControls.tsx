"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPublicShareRequest, loadPublicShareStatusRequest, PersistenceRequestError, revokePublicShareRequest, type PublicShareStatus } from "../services/studyPersistenceClient";

export function PublicShareControls({ studySetId, title, signInPath }: { studySetId: string; title: string; signInPath: string }) {
  const [status, setStatus] = useState<PublicShareStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => { void loadPublicShareStatusRequest(studySetId).then(setStatus).catch(() => setError("Sharing settings are temporarily unavailable.")); }, [studySetId]);
  const publicUrl = status?.publicPath && typeof window !== "undefined" ? new URL(status.publicPath, window.location.origin).toString() : "";

  function authError(caught: unknown) { if (caught instanceof PersistenceRequestError && caught.status === 401) { window.location.assign(signInPath); return true; } return false; }
  async function create() { setBusy(true); setError(""); try { setStatus(await createPublicShareRequest(studySetId)); dialogRef.current?.close(); } catch (caught) { if (!authError(caught)) setError(caught instanceof Error ? caught.message : "We couldn't create the link."); } finally { setBusy(false); } }
  async function revoke() { setBusy(true); setError(""); try { await revokePublicShareRequest(studySetId); setStatus({ active: false, publicPath: null, createdAt: null }); setCopied(false); } catch (caught) { if (!authError(caught)) setError(caught instanceof Error ? caught.message : "We couldn't turn off the link."); } finally { setBusy(false); } }
  async function copy() { if (!publicUrl) return; try { await navigator.clipboard.writeText(publicUrl); setCopied(true); window.setTimeout(() => setCopied(false), 1800); } catch { setError("Copy failed. Select the link and copy it manually."); } }

  return (
    <section className="public-share-controls" aria-labelledby={`${titleId}-section`}>
      <div><span className="step-label">Optional public sharing</span><h2 id={`${titleId}-section`}>Share flashcards by link</h2><p>Private by default. Only the deck title, questions and answers are included.</p></div>
      {!status?.active ? <button className="secondary-button" type="button" disabled={busy || status === null} onClick={() => { setError(""); dialogRef.current?.showModal(); }}>Share flashcard deck</button> : <div className="public-share-active"><label><span>Read-only public link</span><input readOnly value={publicUrl} onFocus={(event) => event.currentTarget.select()} /></label><div><button className="secondary-button" type="button" onClick={() => void copy()}>{copied ? "Copied" : "Copy Public Link"}</button><a className="secondary-button link-button" href={status.publicPath || "#"} target="_blank" rel="noreferrer">Open</a><button className="danger-button" type="button" disabled={busy} onClick={() => void revoke()}>{busy ? "Turning off…" : "Turn Off Public Link"}</button></div></div>}
      {error && <p className="dialog-error" role="alert">{error}</p>}
      <dialog ref={dialogRef} className="management-dialog public-share-dialog" aria-labelledby={titleId} onCancel={(event) => { if (busy) event.preventDefault(); }}>
        <form onSubmit={(event) => { event.preventDefault(); void create(); }}><span className="dialog-icon rename" aria-hidden="true">↗</span><h2 id={titleId}>Make “{title}” viewable by link?</h2><p>Anyone with the link can read this deck’s title, questions and answers. Your source text, account, study history and analytics stay private. The page cannot be edited and will not be listed or indexed.</p><p><b>You can turn this link off at any time.</b></p>{error && <p className="dialog-error" role="alert">{error}</p>}<div className="dialog-actions"><button className="secondary-button" type="button" disabled={busy} onClick={() => dialogRef.current?.close()}>Cancel</button><button className="primary-button" type="submit" disabled={busy}>{busy ? "Creating…" : "Create Public Link"}</button></div></form>
      </dialog>
    </section>
  );
}

