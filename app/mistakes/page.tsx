import { chatGPTSignInPath, chatGPTSignOutPath, requireChatGPTUser } from "../chatgpt-auth";
import { MistakeNotebookApp } from "../components/MistakeNotebookApp";

export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<{ review?: string; planTask?: string }> };
export default async function MistakesPage({ searchParams }: Props) {
  const query = await searchParams; const review = query.review === "1"; const planTaskId = typeof query.planTask === "string" ? query.planTask : null;
  const returnTo = `/mistakes${review ? "?review=1" : ""}`; const user = await requireChatGPTUser(returnTo);
  return <MistakeNotebookApp user={user} signInPath={chatGPTSignInPath(returnTo)} signOutPath={chatGPTSignOutPath("/")} initialReview={review} planTaskId={planTaskId} />;
}

