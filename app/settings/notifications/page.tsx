import { chatGPTSignInPath, chatGPTSignOutPath, requireChatGPTUser } from "../../chatgpt-auth";
import { NotificationSettingsApp } from "../../components/NotificationSettingsApp";
export const dynamic="force-dynamic";
export default async function NotificationSettingsPage(){const user=await requireChatGPTUser("/settings/notifications");return <NotificationSettingsApp user={user} signInPath={chatGPTSignInPath("/settings/notifications")} signOutPath={chatGPTSignOutPath("/")}/>;}
