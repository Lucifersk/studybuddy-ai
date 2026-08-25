import { chatGPTSignOutPath, requireChatGPTUser } from "../../chatgpt-auth";
import { BillingSuccessApp } from "../../components/BillingSuccessApp";
import { safeBillingReturnPath } from "../../services/billingPersistence.ts";

export const dynamic = "force-dynamic";
type Props = { searchParams: Promise<{ session_id?: string; returnTo?: string }> };

export default async function BillingSuccessPage({ searchParams }: Props) {
  const query = await searchParams;
  const sessionId = typeof query.session_id === "string" ? query.session_id : "";
  const returnTo = safeBillingReturnPath(query.returnTo);
  const returnPath = `/billing/success?session_id=${encodeURIComponent(sessionId)}&returnTo=${encodeURIComponent(returnTo)}`;
  const user = await requireChatGPTUser(returnPath);
  return <BillingSuccessApp user={user} sessionId={sessionId} returnTo={returnTo} signOutPath={chatGPTSignOutPath("/")} />;
}
