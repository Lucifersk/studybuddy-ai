import { PublicLandingPage } from "../components/PublicLandingPage";
import { PUBLIC_PAGES } from "../utils/publicContent";
import { publicMetadata } from "../utils/seo";
const page = PUBLIC_PAGES["lecture-to-notes"];
export const metadata = publicMetadata(page);
export default function LectureNotesPage() { return <PublicLandingPage page={page} />; }

