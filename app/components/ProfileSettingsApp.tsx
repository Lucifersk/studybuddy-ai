"use client";

import { createBrowserClient } from "@supabase/ssr";
import { useEffect, useState, type FormEvent } from "react";
import type { ChatGPTUser } from "../chatgpt-auth";
import type { StudyLevel } from "../services/onboardingPersistence";
import { loadOnboardingRequest, saveOnboardingPreferencesRequest } from "../services/studyPersistenceClient";
import { AppHeader } from "./AppHeader";

type Props = {
  user: ChatGPTUser;
  signInPath: string;
  signOutPath: string;
  supabaseUrl: string;
  publishableKey: string;
  setup: boolean;
  returnTo: string;
};

function metadataText(value: unknown, maxLength: number) {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

export function ProfileSettingsApp({ user, signInPath, signOutPath, supabaseUrl, publishableKey, setup, returnTo }: Props) {
  const configured = Boolean(supabaseUrl && publishableKey);
  const [name, setName] = useState(user.fullName || "");
  const [studyLevel, setStudyLevel] = useState<StudyLevel | "">("");
  const [subject, setSubject] = useState("");
  const [institution, setInstitution] = useState("");
  const [course, setCourse] = useState("");
  const [academicYear, setAcademicYear] = useState("");
  const [goal, setGoal] = useState("");
  const [onboardingDismissed, setOnboardingDismissed] = useState(false);
  const [canSave, setCanSave] = useState(false);
  const [loading, setLoading] = useState(configured);
  const [saving, setSaving] = useState(false);
  const [savedName, setSavedName] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState(configured ? "" : "Account settings are unavailable right now.");

  useEffect(() => {
    if (!supabaseUrl || !publishableKey) return;
    let active = true;
    const supabase = createBrowserClient(supabaseUrl, publishableKey);
    void Promise.all([supabase.auth.getUser(), loadOnboardingRequest()]).then(([auth, preferences]) => {
      if (!active) return;
      if (auth.error || !auth.data.user) {
        setError("Your session expired. Please sign in again.");
        setLoading(false);
        return;
      }
      const metadata = auth.data.user.user_metadata || {};
      setName(metadataText(metadata.full_name, 60));
      setStudyLevel(preferences.onboarding.studyLevel || "");
      setSubject(preferences.onboarding.subject || "");
      setOnboardingDismissed(preferences.onboarding.onboardingDismissed);
      setInstitution(metadataText(metadata.institution_name, 80));
      setCourse(metadataText(metadata.course_name, 80));
      setAcademicYear(metadataText(metadata.academic_year, 40));
      setGoal(metadataText(metadata.study_goal, 240));
      setCanSave(true);
      setLoading(false);
    }).catch((caught) => {
      if (!active) return;
      setError(caught instanceof Error ? `Profile details could not load: ${caught.message}` : "Profile details could not load. Refresh and try again.");
      setLoading(false);
    });
    return () => { active = false; };
  }, [supabaseUrl, publishableKey]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fullName = name.trim().replace(/\s+/g, " ");
    if (fullName.length < 2 || fullName.length > 60) { setError("Enter a name between 2 and 60 characters."); return; }
    if (!supabaseUrl || !publishableKey || !canSave) { setError("Profile details are unavailable. Refresh and try again."); return; }
    setSaving(true);
    setStatus("");
    setError("");
    try {
      const supabase = createBrowserClient(supabaseUrl, publishableKey);
      const { error: updateError } = await supabase.auth.updateUser({ data: {
        full_name: fullName,
        institution_name: institution.trim(),
        course_name: course.trim(),
        academic_year: academicYear.trim(),
        study_goal: goal.trim(),
        profile_setup_completed: true,
      } });
      if (updateError) throw updateError;
      try {
        await saveOnboardingPreferencesRequest({ studyLevel: studyLevel || null, subject: subject.trim() || null, dismissed: onboardingDismissed });
      } catch (caught) {
        setError(caught instanceof Error ? `Account details saved, but study preferences were not: ${caught.message}` : "Account details saved, but study preferences were not. Try again.");
        return;
      }
      setSavedName(fullName);
      if (setup) { window.location.assign(returnTo); return; }
      setStatus("Profile saved. Your updated name will appear across Buddy AI after the next page load.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Profile could not be saved. Try again.");
    } finally {
      setSaving(false);
    }
  }

  async function skip() {
    if (!supabaseUrl || !publishableKey) { window.location.assign(returnTo); return; }
    setSaving(true);
    setError("");
    try {
      const supabase = createBrowserClient(supabaseUrl, publishableKey);
      const { error: updateError } = await supabase.auth.updateUser({ data: { profile_setup_completed: true } });
      if (updateError) throw updateError;
      window.location.assign(returnTo);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not continue. Try again.");
    } finally {
      setSaving(false);
    }
  }

  const headerUser = savedName ? { ...user, fullName: savedName, displayName: savedName } : user;
  return <main className="app-shell settings-shell profile-shell">
    <AppHeader user={headerUser} signInPath={signInPath} signOutPath={signOutPath} />
    <section className="settings-page profile-page">
      <header><span className="step-label">{setup ? "Welcome to Buddy AI" : "Account"}</span><h1>{setup ? "Make this study space yours" : "Your profile"}</h1><p>{setup ? "Add a few useful details now, or skip and complete your profile later." : "Keep your account and study details up to date."}</p></header>
      <div className="profile-overview"><span className="profile-avatar" aria-hidden="true">{(name.trim() || user.email).slice(0, 1).toUpperCase()}</span><div><b>{name.trim() || "Your profile"}</b><small>{user.email}</small></div></div>
      <form onSubmit={(event) => { void save(event); }}>
        <section className="settings-card profile-card"><div><h2>Account details</h2><p>Your email is used to sign in and cannot be changed here.</p></div>
          <div className="profile-form-grid"><label className="profile-field"><span>Full name <b>*</b></span><input required minLength={2} maxLength={60} autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} disabled={loading || saving} placeholder="Your full name" /></label><label className="profile-field"><span>Email address</span><input type="email" value={user.email} disabled readOnly /></label></div>
        </section>
        <section className="settings-card profile-card"><div><h2>Education</h2><p>Optional details about where and what you study.</p></div>
          <div className="profile-form-grid"><label className="profile-field"><span>Study level</span><select value={studyLevel} onChange={(event) => setStudyLevel(event.target.value as StudyLevel | "")} disabled={loading || saving}><option value="">Choose a level</option><option value="school">School</option><option value="university">University</option><option value="competitive-exam">Competitive exam</option><option value="certification">Certification</option><option value="other">Other</option></select></label><label className="profile-field"><span>School or institution</span><input maxLength={80} autoComplete="organization" value={institution} onChange={(event) => setInstitution(event.target.value)} disabled={loading || saving} placeholder="e.g. Your college" /></label></div>
          <div className="profile-form-grid"><label className="profile-field"><span>Course or programme</span><input maxLength={80} value={course} onChange={(event) => setCourse(event.target.value)} disabled={loading || saving} placeholder="e.g. B.Tech Computer Science" /></label><label className="profile-field"><span>Year or semester</span><input maxLength={40} value={academicYear} onChange={(event) => setAcademicYear(event.target.value)} disabled={loading || saving} placeholder="e.g. 2nd year or Semester 4" /></label></div>
        </section>
        <section className="settings-card profile-card"><div><h2>Study focus</h2><p>Your subject also appears in your getting-started preferences.</p></div>
          <label className="profile-field"><span>Main subject</span><input maxLength={80} value={subject} onChange={(event) => setSubject(event.target.value)} disabled={loading || saving} placeholder="e.g. Operating Systems" /></label>
          <label className="profile-field"><span>What are you working towards?</span><textarea rows={3} maxLength={240} value={goal} onChange={(event) => setGoal(event.target.value)} disabled={loading || saving} placeholder="e.g. Revise for my exams, understand lectures better…" /><small>{goal.length}/240 characters</small></label>
        </section>
        <div className="profile-related-links"><a href="/study-plan"><b>Study Plan →</b><span>Set exam dates and daily study tasks</span></a><a href="/settings/notifications"><b>Study reminders →</b><span>Choose reminders and notification times</span></a></div>
        {loading && <p className="profile-status" role="status">Loading your profile…</p>}
        {error && <p className="profile-error" role="alert">{error} {error.includes("session expired") && <a href={signInPath}>Sign in</a>}</p>}
        {status && <p className="profile-status" role="status">{status}</p>}
        <div className="profile-actions"><button type="submit" className="primary-button" disabled={loading || saving || !canSave}>{saving ? "Saving…" : setup ? "Save and continue" : "Save profile"}</button>{setup && <button type="button" className="secondary-button" disabled={loading || saving} onClick={() => { void skip(); }}>Skip for now</button>}</div>
      </form>
    </section>
  </main>;
}
