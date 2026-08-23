import { chatGPTSignInPath, chatGPTSignOutPath, requireChatGPTUser } from "../chatgpt-auth";
import { LearningInsightsApp } from "../components/LearningInsightsApp";

export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<{ lecture?: string | string[] }> };

export default async function ProgressPage({ searchParams }: Props) {
  const query = await searchParams;
  const lectureId = typeof query.lecture === "string" ? query.lecture : null;
  const returnTo = `/progress${lectureId ? `?lecture=${encodeURIComponent(lectureId)}` : ""}`;
  const user = await requireChatGPTUser(returnTo);
  return <LearningInsightsApp user={user} signInPath={chatGPTSignInPath(returnTo)} signOutPath={chatGPTSignOutPath("/")} initialLectureId={lectureId} />;
}
