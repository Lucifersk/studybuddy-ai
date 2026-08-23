import { chatGPTSignInPath, chatGPTSignOutPath, requireChatGPTUser } from "../chatgpt-auth";
import { ReviewApp } from "../components/ReviewApp";

export const dynamic = "force-dynamic";
type Props = { searchParams: Promise<{ studySet?: string | string[]; planTask?: string | string[] }> };

export default function ReviewPage(props: Props) {
  return <ProtectedReviewPage {...props} />;
}

async function ProtectedReviewPage({ searchParams }: Props) {
  const query = await searchParams;
  const studySetId = typeof query.studySet === "string" ? query.studySet : null;
  const planTaskId = typeof query.planTask === "string" ? query.planTask : null;
  const params = new URLSearchParams(); if (studySetId) params.set("studySet", studySetId); if (planTaskId) params.set("planTask", planTaskId);
  const returnTo = `/review${params.size ? `?${params}` : ""}`;
  const user = await requireChatGPTUser(returnTo);
  return <ReviewApp studySetId={studySetId} planTaskId={planTaskId} user={user} signInPath={chatGPTSignInPath(returnTo)} signOutPath={chatGPTSignOutPath("/")} />;
}
