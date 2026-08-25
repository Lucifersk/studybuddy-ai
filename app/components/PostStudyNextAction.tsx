"use client";

import { useEffect, useState } from "react";
import type { DashboardData } from "../services/dashboardTypes";
import type { NextStudyAction } from "../services/retentionTypes";
import { loadDashboardRequest } from "../services/studyPersistenceClient";
import { trackProductEvent } from "../utils/productAnalytics";

function eventFor(action: NextStudyAction) {
  if (action.type === "flashcard_review" || action.type === "maintenance_review") return "daily_review_started" as const;
  if (action.type === "weak_topic") return "weak_topic_review_started" as const;
  if (action.type === "mistake_review") return "mistake_review_started" as const;
  if (action.type === "unfinished_study") return "continue_studying_clicked" as const;
  return "start_studying_clicked" as const;
}

export function PostStudyNextAction({ completedMessage }: { completedMessage: string }) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    let active = true;
    void loadDashboardRequest().then((value) => { if (active) setData(value); }).catch(() => undefined);
    return () => { active = false; };
  }, []);

  const action = data?.retention?.nextAction || null;
  if (!data?.retention) return null;
  if (done || !action) return <aside className="post-study-next caught-up" role="status"><span aria-hidden="true">✓</span><div><b>{completedMessage}</b><p>You’re caught up for today. Come back when your next review is ready.</p></div><a className="secondary-button link-button" href="/dashboard">Back to Today</a></aside>;

  return <aside className="post-study-next" aria-labelledby="post-study-next-heading">
    <span aria-hidden="true">→</span>
    <div><small>{completedMessage}</small><h2 id="post-study-next-heading">Next recommended: {action.title}</h2><p>{action.detail}{action.estimatedMinutes ? ` · ~${action.estimatedMinutes} min` : ""}</p></div>
    <div className="post-study-next-actions"><a className="primary-button link-button" href={action.destination} onClick={() => trackProductEvent(eventFor(action), { eventContext: action.returnReason })}>{action.label}</a><button type="button" className="text-button" onClick={() => { setDone(true); trackProductEvent("done_for_today", { eventContext: "caught_up" }); }}>Done for Today</button></div>
  </aside>;
}

