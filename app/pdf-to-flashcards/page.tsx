import { PublicLandingPage } from "../components/PublicLandingPage";
import { PUBLIC_PAGES } from "../utils/publicContent";
import { publicMetadata } from "../utils/seo";
const page = PUBLIC_PAGES["pdf-to-flashcards"];
export const metadata = publicMetadata(page);
export default function PdfFlashcardsPage() { return <PublicLandingPage page={page} />; }

