import type { PlanOverview } from "./planPersistence";

export async function loadPlanOverview() {
  const response = await fetch("/api/plan", { cache: "no-store" });
  const body = await response.json().catch(() => ({})) as { overview?: PlanOverview; message?: string; error?: string };
  if (!response.ok || !body.overview) throw new Error(body.message || body.error || "Plan information is unavailable.");
  return body.overview;
}
