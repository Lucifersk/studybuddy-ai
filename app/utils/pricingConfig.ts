export type BillingInterval = "monthly" | "yearly";

export type PublicPrice = {
  interval: BillingInterval;
  amountMinor: number;
  currency: string;
  formatted: string;
};

export type PublicPricing = {
  provider: "stripe";
  configured: boolean;
  monthly: PublicPrice | null;
  yearly: PublicPrice | null;
  yearlySavingsPercent: number | null;
  configurationMessage: string | null;
};

export type TrustedBillingConfig = {
  provider: "stripe";
  secretKey: string;
  webhookSecret: string;
  monthly: PublicPrice & { priceId: string };
  yearly: PublicPrice & { priceId: string };
};

type Environment = Record<string, string | undefined>;

const PRICE_ID = /^price_[A-Za-z0-9_]+$/;
const SECRET_KEY = /^sk_(test|live)_[A-Za-z0-9_]+$/;
const WEBHOOK_SECRET = /^whsec_[A-Za-z0-9_]+$/;

function positiveInteger(value: string | undefined) {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

function currency(value: string | undefined) {
  const parsed = (value || "").trim().toUpperCase();
  return /^[A-Z]{3}$/.test(parsed) ? parsed : null;
}

export function formatBillingAmount(amountMinor: number, currencyCode: string) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: currencyCode,
    minimumFractionDigits: amountMinor % 100 === 0 ? 0 : 2,
  }).format(amountMinor / 100);
}

function publicPrice(interval: BillingInterval, amountMinor: number | null, currencyCode: string | null): PublicPrice | null {
  if (!amountMinor || !currencyCode) return null;
  return { interval, amountMinor, currency: currencyCode, formatted: formatBillingAmount(amountMinor, currencyCode) };
}

export function getPublicPricing(environment: Environment = process.env): PublicPricing {
  const currencyCode = currency(environment.BUDDY_BILLING_CURRENCY);
  const monthly = publicPrice("monthly", positiveInteger(environment.BUDDY_PRO_MONTHLY_AMOUNT_MINOR), currencyCode);
  const yearly = publicPrice("yearly", positiveInteger(environment.BUDDY_PRO_YEARLY_AMOUNT_MINOR), currencyCode);
  const configured = environment.BILLING_PROVIDER === "stripe"
    && Boolean(monthly && yearly)
    && PRICE_ID.test(environment.STRIPE_MONTHLY_PRICE_ID || "")
    && PRICE_ID.test(environment.STRIPE_YEARLY_PRICE_ID || "")
    && SECRET_KEY.test(environment.STRIPE_SECRET_KEY || "")
    && WEBHOOK_SECRET.test(environment.STRIPE_WEBHOOK_SECRET || "");
  const yearlySavingsPercent = monthly && yearly && yearly.amountMinor < monthly.amountMinor * 12
    ? Math.round((1 - yearly.amountMinor / (monthly.amountMinor * 12)) * 100)
    : null;
  return {
    provider: "stripe",
    configured,
    monthly,
    yearly,
    yearlySavingsPercent,
    configurationMessage: configured ? null : "Buddy AI Pro checkout is temporarily unavailable. Free study tools remain fully available.",
  };
}

export function getTrustedBillingConfig(environment: Environment = process.env): TrustedBillingConfig | null {
  const pricing = getPublicPricing(environment);
  if (!pricing.configured || !pricing.monthly || !pricing.yearly) return null;
  return {
    provider: "stripe",
    secretKey: environment.STRIPE_SECRET_KEY!,
    webhookSecret: environment.STRIPE_WEBHOOK_SECRET!,
    monthly: { ...pricing.monthly, priceId: environment.STRIPE_MONTHLY_PRICE_ID! },
    yearly: { ...pricing.yearly, priceId: environment.STRIPE_YEARLY_PRICE_ID! },
  };
}

export function trustedPriceForInterval(config: TrustedBillingConfig, interval: BillingInterval) {
  return interval === "monthly" ? config.monthly : config.yearly;
}
