import { chatGPTSignInPath, chatGPTSignOutPath, requireChatGPTUser } from "../../chatgpt-auth";
import { SavedLectureApp } from "../../components/SavedLectureApp";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string; question?: string }> };

export default async function LecturePage({ params, searchParams }: Props) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const user = await requireChatGPTUser(`/lecture/${encodeURIComponent(id)}`);
  return <SavedLectureApp id={id} user={user} signInPath={chatGPTSignInPath(`/lecture/${encodeURIComponent(id)}`)} signOutPath={chatGPTSignOutPath("/")} initialTab={query.tab === "tutor" ? "tutor" : "transcript"} initialTutorQuestion={typeof query.question === "string" ? query.question.slice(0, 3_000) : ""} />;
}
