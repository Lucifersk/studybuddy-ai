import type { StudyReminder } from "./notificationTypes.ts";
import { fetchProvider } from "../utils/providerRuntime.ts";

export type EmailDeliveryResult = { providerMessageId: string };

function safeOrigin(value: string | undefined) {
  if (!value) return null;
  try { const url = new URL(value); return url.protocol === "https:" ? url.origin : null; } catch { return null; }
}
function html(value: string) { return value.replace(/[&<>"']/g, (char) => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" })[char]!); }

export async function sendStudyReminderEmail(args: { to: string; reminder: StudyReminder; idempotencyKey: string; fetcher?: typeof fetch; environment?: Record<string, string | undefined> }): Promise<EmailDeliveryResult> {
  const environment = args.environment || process.env;
  const origin = safeOrigin(environment.BUDDY_APP_URL);
  const apiKey = environment.RESEND_API_KEY?.trim(); const from = environment.BUDDY_REMINDER_FROM_EMAIL?.trim();
  if (!origin || !apiKey || !from) throw new Error("email_not_configured");
  const actionUrl = `${origin}${args.reminder.actionHref.startsWith("/") ? args.reminder.actionHref : "/dashboard"}`;
  const settingsUrl = `${origin}/settings/notifications`;
  const response = await fetchProvider("https://api.resend.com/emails", { method:"POST", headers:{ "Content-Type":"application/json", Authorization:`Bearer ${apiKey}`, "Idempotency-Key":args.idempotencyKey, "User-Agent":"Buddy-AI-Study-Reminders/1.0" }, body:JSON.stringify({ from, to:[args.to], subject:args.reminder.title, html:`<div style="font-family:Arial,sans-serif;max-width:520px"><h2>Buddy AI</h2><p>${html(args.reminder.body)}</p><p><a href="${html(actionUrl)}">${html(args.reminder.actionLabel)}</a></p><p style="font-size:12px;color:#667085"><a href="${html(settingsUrl)}">Manage study reminders</a></p></div>`, text:`Buddy AI\n\n${args.reminder.body}\n\n${args.reminder.actionLabel}: ${actionUrl}\n\nManage study reminders: ${settingsUrl}` }) }, args.fetcher || fetch, 15_000);
  const body = await response.json().catch(() => ({})) as { id?: string; name?: string };
  if (!response.ok || !body.id) throw new Error(body.name || `email_${response.status}`);
  return { providerMessageId: body.id };
}
