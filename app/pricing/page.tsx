import { chatGPTSignInPath, chatGPTSignOutPath, getChatGPTUser } from "../chatgpt-auth";
import { PlansApp } from "../components/PlansApp";
import { safeBillingReturnPath, type UpgradeSource } from "../services/billingPersistence.ts";
import { getPublicPricing, type BillingInterval } from "../utils/pricingConfig.ts";
import { publicMetadata } from "../utils/seo";

export const dynamic = "force-dynamic";
export const metadata = publicMetadata({ title: "Buddy AI Pricing — Free and Pro study plans", description: "Compare Buddy AI Free and Pro plans for PDF study, lecture transcription, AI generation, tutor messages and adaptive practice.", path: "/pricing" });

type Props = { searchParams: Promise<{ billing?: string; source?: string; returnTo?: string; checkout?: string; portal?: string }> };
const SOURCES = new Set<UpgradeSource>(["pricing_page", "account_page", "generation_limit", "tutor_limit", "transcription_limit", "lecture_limit", "pdf_limit", "adaptive_limit", "dashboard"]);

export default async function PricingPage({ searchParams }: Props) {
  const [user, query] = await Promise.all([getChatGPTUser(), searchParams]);
  const interval: BillingInterval = query.billing === "yearly" ? "yearly" : "monthly";
  const source = SOURCES.has(query.source as UpgradeSource) ? query.source as UpgradeSource : "pricing_page";
  return <PlansApp user={user} signInPath={chatGPTSignInPath("/pricing")} signOutPath={chatGPTSignOutPath("/pricing")} pricing={getPublicPricing()} initialInterval={interval} upgradeSource={source} returnTo={safeBillingReturnPath(query.returnTo)} checkoutCanceled={query.checkout === "cancelled"} portalReturned={query.portal === "returned"} resumeCheckout={query.checkout === "resume"} />;
}
