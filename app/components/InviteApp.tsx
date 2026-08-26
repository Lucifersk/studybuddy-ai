"use client";

import { useEffect, useMemo, useState } from "react";
import type { ChatGPTUser } from "../chatgpt-auth.ts";
import type { ReferralSummary } from "../services/referralPersistence.ts";
import { AppHeader } from "./AppHeader.tsx";

type Props = { user: ChatGPTUser; signInPath: string; signOutPath: string };

export function InviteApp({ user, signInPath, signOutPath }: Props) {
  const [referral, setReferral] = useState<ReferralSummary | null>(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  useEffect(() => { void fetch("/api/referrals", { cache: "no-store" }).then(async (response) => { const body = await response.json() as { referral?: ReferralSummary; error?: string }; if (!response.ok || !body.referral) throw new Error(body.error || "Invite details are unavailable."); setReferral(body.referral); }).catch((caught) => setError(caught instanceof Error ? caught.message : "Invite details are unavailable.")); }, []);
  const inviteUrl = useMemo(() => referral && typeof window !== "undefined" ? `${window.location.origin}${referral.referralPath}` : "", [referral]);
  const record = (eventName: "referral_link_copied" | "referral_link_shared") => { void fetch("/api/referrals", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ eventName }) }); };
  const copy = async () => { if (!inviteUrl) return; await navigator.clipboard.writeText(inviteUrl); setCopied(true); record("referral_link_copied"); window.setTimeout(() => setCopied(false), 1800); };
  const share = async () => { if (!inviteUrl) return; if (navigator.share) { await navigator.share({ title: "Buddy AI", text: "Turn your notes, PDFs and lectures into smarter study material with Buddy AI.", url: inviteUrl }); record("referral_link_shared"); } else await copy(); };
  return <main className="app-shell invite-shell">
    <AppHeader user={user} signInPath={signInPath} signOutPath={signOutPath} active="invite" />
    <section className="invite-page">
      <header className="invite-hero"><div><span className="step-label">Invite & earn</span><h1>Study better, together.</h1><p>Share Buddy AI with a friend. When they save their first real study set, you both earn 5 bonus AI generations.</p></div><div className="invite-balance"><small>Available bonus</small><strong>{referral?.bonusCreditsAvailable ?? "—"}</strong><span>AI generations</span></div></header>
      {error ? <p className="invite-error" role="alert">{error}</p> : !referral ? <div className="dashboard-loading" role="status" aria-label="Loading invite details"><i/><i/><i/></div> : <>
        <section className="invite-link-card" aria-labelledby="invite-link-title"><div><span className="step-label">Your private invite link</span><h2 id="invite-link-title">Give 5 credits, get 5 credits</h2><p>Only share with people who genuinely want to study. No contact uploads or automatic messages.</p></div><label htmlFor="invite-url">Invite link</label><div className="invite-link-row"><input id="invite-url" readOnly value={inviteUrl} onFocus={(event) => event.currentTarget.select()} aria-label="Your Buddy AI invite link"/><button className="primary-button" type="button" onClick={() => void copy()}>{copied ? "Copied!" : "Copy link"}</button><button className="secondary-button" type="button" onClick={() => void share()}>Share</button></div></section>
        <section className="invite-stats" aria-label="Referral statistics"><article><small>Friends joined</small><strong>{referral.friendsJoined}</strong><span>Attributed signups</span></article><article><small>Qualified</small><strong>{referral.qualifiedFriends}</strong><span>Reached first value</span></article><article><small>Rewards earned</small><strong>{referral.rewardsEarned}</strong><span>Bonus generations</span></article></section>
        <div className="invite-grid"><section className="invite-how"><span className="step-label">How it works</span><ol><li><b>Share your link</b><span>Your friend gets 30 days to create a new account.</span></li><li><b>They start studying</b><span>A click or signup alone does not qualify.</span></li><li><b>Both earn credits</b><span>Saving their first study set unlocks {referral.rewardCreditsPerPerson} credits each.</span></li></ol><small>You can earn rewards for up to {referral.monthlyRewardCap} qualified friends each UTC month. This month: {referral.monthlyRewards}/{referral.monthlyRewardCap}.</small></section><section className="invite-activity"><span className="step-label">Recent activity</span><h2>Invite status</h2>{referral.recent.length ? <ul>{referral.recent.map((item) => <li key={item.id}><span className={`invite-status ${item.status}`}>{item.status === "reward_earned" ? "Reward earned" : item.status === "ineligible" ? "Ineligible" : "Pending"}</span><time dateTime={new Date(item.joinedAt).toISOString()}>{new Date(item.joinedAt).toLocaleDateString()}</time></li>)}</ul> : <p>No friends have joined through your link yet.</p>}<small>For privacy, Buddy AI never shows a friend’s identity or study activity here.</small></section></div>
      </>}
    </section>
  </main>;
}

