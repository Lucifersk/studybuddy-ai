import { PublicLandingPage } from "../components/PublicLandingPage";
import { PUBLIC_PAGES } from "../utils/publicContent";
import { publicMetadata } from "../utils/seo";
const page = PUBLIC_PAGES["pdf-to-quiz"];
export const metadata = publicMetadata(page);
export default function PdfQuizPage() { return <PublicLandingPage page={page} />; }

