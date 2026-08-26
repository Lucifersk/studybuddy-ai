import type { Metadata } from "next";
import { chatGPTSignInPath, chatGPTSignOutPath, requireChatGPTUser } from "../../chatgpt-auth";
import { PublicLandingPage } from "../../components/PublicLandingPage";
import { subjectPage } from "../../utils/publicContent";
import { PRIVATE_ROBOTS, publicMetadata } from "../../utils/seo";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ attempt?: string | string[]; planTask?: string | string[] }> };

export default function StudySetPage(props: Props) {
  return <ResolvedStudyPage {...props} />;
}

export async function generateMetadata({ params }: Pick<Props, "params">): Promise<Metadata> {
  const page = subjectPage((await params).id);
  return page ? publicMetadata(page) : PRIVATE_ROBOTS;
}

async function ResolvedStudyPage(props: Props) {
  const page = subjectPage((await props.params).id);
  return page ? <PublicLandingPage page={page} /> : <ProtectedStudySetPage {...props} />;
}

async function ProtectedStudySetPage({ params, searchParams }: Props) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const attempt = typeof query.attempt === "string" ? query.attempt : null;
  const planTaskId = typeof query.planTask === "string" ? query.planTask : null;
  const paramsValue = new URLSearchParams(); if (attempt) paramsValue.set("attempt", attempt); if (planTaskId) paramsValue.set("planTask", planTaskId);
  const returnTo = `/study/${encodeURIComponent(id)}${paramsValue.size ? `?${paramsValue}` : ""}`;
  const user = await requireChatGPTUser(returnTo);
  const { SavedStudySetApp } = await import("../../components/SavedStudySetApp");
  return <SavedStudySetApp studySetId={id} initialAttemptId={attempt} planTaskId={planTaskId} user={user} signInPath={chatGPTSignInPath(returnTo)} signOutPath={chatGPTSignOutPath("/")} />;
}
