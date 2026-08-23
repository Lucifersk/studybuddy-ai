import { chatGPTSignInPath, chatGPTSignOutPath, getChatGPTUser } from "../../chatgpt-auth";
import { LectureRecorderApp } from "../../components/LectureRecorderApp";

export const dynamic = "force-dynamic";

export default async function NewLecturePage() {
  const user = await getChatGPTUser();
  return <LectureRecorderApp user={user} signInPath={chatGPTSignInPath("/lecture/new")} signOutPath={chatGPTSignOutPath("/lecture/new")} />;
}
