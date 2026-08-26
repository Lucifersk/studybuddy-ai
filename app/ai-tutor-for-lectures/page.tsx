import { PublicLandingPage } from "../components/PublicLandingPage";
import { PUBLIC_PAGES } from "../utils/publicContent";
import { publicMetadata } from "../utils/seo";
const page = PUBLIC_PAGES["ai-tutor-for-lectures"];
export const metadata = publicMetadata(page);
export default function LectureTutorPage() { return <PublicLandingPage page={page} />; }

