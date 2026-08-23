import { chatGPTSignInPath, chatGPTSignOutPath, requireChatGPTUser } from "../chatgpt-auth";
import { ReviewApp } from "../components/ReviewApp";

export const dynamic = "force-dynamic";
type Props = { searchParams: Promise<{ studySet?: string | string[] }> };

export default function ReviewPage(props: Props) {
  return <ProtectedReviewPage {...props} />;
}

async function ProtectedReviewPage({ searchParams }: Props) {
  const query = await searchParams;
  const studySetId = typeof query.studySet === "string" ? query.studySet : null;
  const returnTo = `/review${studySetId ? `?studySet=${encodeURIComponent(studySetId)}` : ""}`;
  const user = await requireChatGPTUser(returnTo);
  return <ReviewApp studySetId={studySetId} user={user} signInPath={chatGPTSignInPath(returnTo)} signOutPath={chatGPTSignOutPath("/")} />;
}
