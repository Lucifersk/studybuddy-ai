import { PublicLandingPage } from "../components/PublicLandingPage";
import { PUBLIC_PAGES } from "../utils/publicContent";
import { publicMetadata } from "../utils/seo";
const page = PUBLIC_PAGES.features;
export const metadata = publicMetadata(page);
export default function FeaturesPage() { return <PublicLandingPage page={page} />; }

