import { chatGPTSignInPath, chatGPTSignOutPath, requireChatGPTUser } from "../../chatgpt-auth";
import { SavedStudySetApp } from "../../components/SavedStudySetApp";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ attempt?: string | string[] }> };

export default function StudySetPage(props: Props) {
  return <ProtectedStudySetPage {...props} />;
}

async function ProtectedStudySetPage({ params, searchParams }: Props) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const attempt = typeof query.attempt === "string" ? query.attempt : null;
  const returnTo = `/study/${encodeURIComponent(id)}${attempt ? `?attempt=${encodeURIComponent(attempt)}` : ""}`;
  const user = await requireChatGPTUser(returnTo);
  return <SavedStudySetApp studySetId={id} initialAttemptId={attempt} user={user} signInPath={chatGPTSignInPath(returnTo)} signOutPath={chatGPTSignOutPath("/")} />;
}
