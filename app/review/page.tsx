import { chatGPTSignInPath, chatGPTSignOutPath, requireChatGPTUser } from "../chatgpt-auth";
import { ReviewApp } from "../components/ReviewApp";

export const dynamic = "force-dynamic";
type Props = { searchParams: Promise<{ studySet?: string | string[]; planTask?: string | string[]; limit?: string | string[] }> };

export default function ReviewPage(props: Props) {
  return <ProtectedReviewPage {...props} />;
}

async function ProtectedReviewPage({ searchParams }: Props) {
  const query = await searchParams;
  const studySetId = typeof query.studySet === "string" ? query.studySet : null;
  const planTaskId = typeof query.planTask === "string" ? query.planTask : null;
  const requestedLimit = typeof query.limit === "string" ? Number(query.limit) : 50;
  const sessionLimit = Number.isInteger(requestedLimit) ? Math.max(1, Math.min(50, requestedLimit)) : 50;
  const params = new URLSearchParams(); if (studySetId) params.set("studySet", studySetId); if (planTaskId) params.set("planTask", planTaskId); if (sessionLimit !== 50) params.set("limit", String(sessionLimit));
  const returnTo = `/review${params.size ? `?${params}` : ""}`;
  const user = await requireChatGPTUser(returnTo);
  return <ReviewApp studySetId={studySetId} planTaskId={planTaskId} sessionLimit={sessionLimit} user={user} signInPath={chatGPTSignInPath(returnTo)} signOutPath={chatGPTSignOutPath("/")} />;
}
