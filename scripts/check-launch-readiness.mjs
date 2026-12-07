const env = process.env;

function httpsOrigin(value) {
  try { return Boolean(value && new URL(value).protocol === "https:"); } catch { return false; }
}

function configured(name) { return Boolean(env[name]?.trim()); }
function all(names) { return names.every(configured); }

const billingKeys = [
  "BILLING_PROVIDER", "BUDDY_BILLING_CURRENCY", "BUDDY_PRO_MONTHLY_AMOUNT_MINOR",
  "BUDDY_PRO_YEARLY_AMOUNT_MINOR", "STRIPE_MONTHLY_PRICE_ID", "STRIPE_YEARLY_PRICE_ID",
  "STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET",
];
const reminderKeys = ["RESEND_API_KEY", "BUDDY_REMINDER_FROM_EMAIL", "REMINDER_JOB_SECRET"];
const isVercel = env.VERCEL === "1" || env.BUDDY_DEPLOY_TARGET === "vercel";
const checks = [
  { name: "Secure canonical app URL", required: true, pass: httpsOrigin(env.BUDDY_APP_URL), missing: ["BUDDY_APP_URL"] },
  { name: "Guest quota hash secret", required: true, pass: (env.GUEST_QUOTA_HASH_SECRET?.trim().length || 0) >= 32, missing: ["GUEST_QUOTA_HASH_SECRET (32+ chars)"] },
  { name: "Vercel D1 connection", required: isVercel, pass: httpsOrigin(env.CLOUDFLARE_D1_PROXY_URL) && (env.CLOUDFLARE_D1_PROXY_TOKEN?.trim().length || 0) >= 32, missing: ["CLOUDFLARE_D1_PROXY_URL (HTTPS) and CLOUDFLARE_D1_PROXY_TOKEN (32+ chars)"] },
  { name: "Vercel large audio request setting", required: false, pass: !isVercel || env.VERCEL_SUPPORT_LARGE_REQUEST_BODY === "1", missing: ["VERCEL_SUPPORT_LARGE_REQUEST_BODY=1 and 4 GB function memory for audio segments above the default platform limit"] },
  { name: "AI provider or intentional Smart fallback", required: true, pass: configured("GEMINI_API_KEY") || configured("GROQ_API_KEY") || configured("OPENAI_API_KEY") || /^(true|1|yes)$/i.test(env.BUDDY_ALLOW_SMART_FALLBACK || ""), missing: ["GEMINI_API_KEY, GROQ_API_KEY, OPENAI_API_KEY, or intentional fallback"] },
  { name: "Stripe Pro billing", required: true, pass: env.BILLING_PROVIDER === "stripe" && all(billingKeys), missing: billingKeys.filter((key) => !configured(key)) },
  { name: "Production analytics tag", required: true, pass: env.BUDDY_ANALYTICS_ENV === "production", missing: ["BUDDY_ANALYTICS_ENV=production"] },
  { name: "Email reminder delivery", required: false, pass: all(reminderKeys) && httpsOrigin(env.BUDDY_APP_URL) && (env.REMINDER_JOB_SECRET?.trim().length || 0) >= 24, missing: reminderKeys.filter((key) => !configured(key)) },
];

console.log("Buddy AI launch configuration (values hidden)");
for (const check of checks) console.log(`${check.pass ? "PASS" : check.required ? "BLOCK" : "OPTIONAL"}  ${check.name}${check.pass ? "" : ` — ${check.missing.join(", ")}`}`);
const blockers = checks.filter((check) => check.required && !check.pass);
if (blockers.length) {
  console.error(`Launch blocked by ${blockers.length} production configuration check${blockers.length === 1 ? "" : "s"}.`);
  process.exitCode = 1;
}
