import { PublicLandingPage } from "../components/PublicLandingPage";
import { PUBLIC_PAGES } from "../utils/publicContent";
import { publicMetadata } from "../utils/seo";
const page = PUBLIC_PAGES["lecture-transcription"];
export const metadata = publicMetadata(page);
export default function LectureTranscriptionPage() { return <PublicLandingPage page={page} />; }

