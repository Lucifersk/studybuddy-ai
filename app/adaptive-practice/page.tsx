import { PublicLandingPage } from "../components/PublicLandingPage";
import { PUBLIC_PAGES } from "../utils/publicContent";
import { publicMetadata } from "../utils/seo";
const page = PUBLIC_PAGES["adaptive-practice"];
export const metadata = publicMetadata(page);
export default function AdaptiveMarketingPage() { return <PublicLandingPage page={page} />; }

