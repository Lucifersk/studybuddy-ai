import { chatGPTSignInPath, chatGPTSignOutPath, requireChatGPTUser } from "../../chatgpt-auth";
import { SavedStudySetApp } from "../../components/SavedStudySetApp";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ attempt?: string | string[]; planTask?: string | string[] }> };

export default function StudySetPage(props: Props) {
  return <ProtectedStudySetPage {...props} />;
}

async function ProtectedStudySetPage({ params, searchParams }: Props) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const attempt = typeof query.attempt === "string" ? query.attempt : null;
  const planTaskId = typeof query.planTask === "string" ? query.planTask : null;
  const paramsValue = new URLSearchParams(); if (attempt) paramsValue.set("attempt", attempt); if (planTaskId) paramsValue.set("planTask", planTaskId);
  const returnTo = `/study/${encodeURIComponent(id)}${paramsValue.size ? `?${paramsValue}` : ""}`;
  const user = await requireChatGPTUser(returnTo);
  return <SavedStudySetApp studySetId={id} initialAttemptId={attempt} planTaskId={planTaskId} user={user} signInPath={chatGPTSignInPath(returnTo)} signOutPath={chatGPTSignOutPath("/")} />;
}
