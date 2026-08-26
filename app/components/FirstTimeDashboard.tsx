"use client";

/* eslint-disable @next/next/no-html-link-for-pages -- Onboarding navigation must remain reliable in the Vinext production runtime. */
import { useState } from "react";
import type { ChatGPTUser } from "../chatgpt-auth";
import type { OnboardingSummary, StudyLevel } from "../services/onboardingPersistence";

type Props = {
  user: ChatGPTUser;
  onboarding: OnboardingSummary;
  hasSession: boolean;
  onDismiss: () => Promise<void>;
  onSavePreferences: (value: { studyLevel: StudyLevel | null; subject: string | null }) => Promise<void>;
};

function firstName(user: ChatGPTUser) {
  return (user.fullName || user.email.split("@")[0] || "there").trim().split(/\s+/)[0];
}

export function FirstTimeDashboard({ user, onboarding, hasSession, onDismiss, onSavePreferences }: Props) {
  const [studyLevel, setStudyLevel] = useState<StudyLevel | "">(onboarding.studyLevel || "");
  const [subject, setSubject] = useState(onboarding.subject || "");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [dismissing, setDismissing] = useState(false);
  const [personalizationOpen, setPersonalizationOpen] = useState(Boolean(onboarding.studyLevel || onboarding.subject));

  const title = onboarding.hasGeneratedStudyMaterial
    ? "Your first study result is ready."
    : onboarding.hasAddedSource
      ? "Finish creating your first study set."
      : `Welcome to Buddy AI, ${firstName(user)}.`;
  const description = onboarding.hasGeneratedStudyMaterial
    ? hasSession ? "Continue your session, start studying, then save it to your dashboard." : "Start a new session or try the sample to create something you can save."
    : onboarding.hasAddedSource
      ? "Continue with your material and choose flashcards or a quiz."
      : "What do you want to study today? Choose a source and reach your first useful result in a few minutes.";

  async function savePreferences() {
    setSaving(true); setMessage("");
    try {
      await onSavePreferences({ studyLevel: studyLevel || null, subject: subject.trim() || null });
      setMessage("Preferences saved. Buddy will still auto-detect your subject when needed.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Preferences couldn't be saved.");
    } finally { setSaving(false); }
  }

  async function dismissGuide() {
    setDismissing(true); setMessage("");
    try { await onDismiss(); }
    catch (error) { setMessage(error instanceof Error ? error.message : "The guide couldn't be hidden."); }
    finally { setDismissing(false); }
  }

  return (
    <section className="first-time-dashboard" aria-labelledby="first-time-heading">
      <div className="first-time-main">
        <span className="step-label">Start your first study session</span>
        <h1 id="first-time-heading">{title}</h1>
        <p>{description}</p>

        {hasSession && <a className="continue-first-session" href="/start">Continue your study session <span aria-hidden="true">→</span></a>}

        <div className="onboarding-actions" aria-label="Choose your study material">
          <a href="/start?start=pdf" aria-label="Upload a PDF to create study material"><span className="onboarding-action-icon pdf" aria-hidden="true">PDF</span><b>Upload PDF</b><small>Turn a document into study tools</small><i aria-hidden="true">→</i></a>
          <a href="/start?start=notes" aria-label="Paste notes to create flashcards or a quiz"><span className="onboarding-action-icon notes" aria-hidden="true">Aa</span><b>Paste Notes</b><small>Create flashcards and quizzes</small><i aria-hidden="true">→</i></a>
          <a href="/lecture/new" aria-label="Record and transcribe a lecture"><span className="onboarding-action-icon lecture" aria-hidden="true">●</span><b>Record Lecture</b><small>Transcribe and study lectures</small><i aria-hidden="true">→</i></a>
        </div>
        <a className="sample-study-link" href="/start?sample=1"><span aria-hidden="true">✦</span><b>Try with Sample Notes</b><small>No personal material needed</small></a>

        <div className="how-buddy-works" aria-labelledby="how-buddy-heading">
          <h2 id="how-buddy-heading">How Buddy AI works</h2>
          <ol><li><span>1</span>Add study material</li><li><span>2</span>Choose flashcards or a quiz</li><li><span>3</span>Study, review, and improve</li></ol>
        </div>
      </div>

      <aside className="getting-started-card" aria-labelledby="getting-started-heading">
        <div className="getting-started-heading"><div><span className="step-label">Getting started</span><h2 id="getting-started-heading">Your first wins</h2></div><button type="button" disabled={dismissing} onClick={() => void dismissGuide()} aria-label="Hide getting-started guide">×</button></div>
        <ul>
          <li className={onboarding.hasAddedSource ? "complete" : ""}><span>{onboarding.hasAddedSource ? "✓" : "1"}</span><div><b>Add study material</b><small>Notes, PDF, or a lecture</small></div></li>
          <li className={onboarding.hasGeneratedStudyMaterial ? "complete" : ""}><span>{onboarding.hasGeneratedStudyMaterial ? "✓" : "2"}</span><div><b>Reach your first result</b><small>Generate useful learning material</small></div></li>
          <li className={onboarding.hasCompletedStudySession ? "complete" : ""}><span>{onboarding.hasCompletedStudySession ? "✓" : "3"}</span><div><b>Complete a study session</b><small>Review cards or finish a quiz</small></div></li>
          <li className={onboarding.hasSavedContent ? "complete" : ""}><span>{onboarding.hasSavedContent ? "✓" : "4"}</span><div><b>Save your first set</b><small>Continue later from Dashboard</small></div></li>
        </ul>

        <button className="personalize-toggle" type="button" aria-expanded={personalizationOpen} onClick={() => setPersonalizationOpen((value) => !value)}>Optional: personalize Buddy AI <span aria-hidden="true">{personalizationOpen ? "−" : "+"}</span></button>
        {personalizationOpen && <div className="onboarding-personalization">
          <label><span>What are you studying?</span><select value={studyLevel} onChange={(event) => setStudyLevel(event.target.value as StudyLevel | "")}><option value="">Choose or skip</option><option value="school">School</option><option value="university">University</option><option value="competitive-exam">Competitive Exam</option><option value="certification">Certification</option><option value="other">Other</option></select></label>
          <label><span>Subject <small>optional</small></span><input value={subject} maxLength={80} placeholder="e.g. Biology" onChange={(event) => setSubject(event.target.value)} /></label>
          <div><button className="secondary-button" type="button" disabled={saving} onClick={() => void savePreferences()}>{saving ? "Saving…" : "Save preferences"}</button><button className="text-button" type="button" onClick={() => setPersonalizationOpen(false)}>Skip for now</button></div>
          {message && <p role={/couldn't/i.test(message) ? "alert" : "status"}>{message}</p>}
        </div>}
        <p className="plan-later-note">Preparing for an exam? Set up a Study Plan later, after adding some material.</p>
      </aside>
    </section>
  );
}
