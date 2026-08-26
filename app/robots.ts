import type { MetadataRoute } from "next";
import { PUBLIC_ORIGIN } from "./utils/seo.ts";

export default function robots(): MetadataRoute.Robots {
  return { rules: [{ userAgent: "*", allow: ["/", "/features", "/pricing", "/study-tools", "/pdf-to-flashcards", "/pdf-to-quiz", "/lecture-to-notes", "/lecture-transcription", "/ai-tutor-for-lectures", "/adaptive-practice", "/study/biology", "/study/computer-science"], disallow: ["/api/", "/start", "/dashboard", "/review", "/progress", "/settings", "/adaptive", "/mistakes", "/study-plan", "/study/", "/lecture/", "/billing/", "/invite", "/shared/"] }], sitemap: `${PUBLIC_ORIGIN}/sitemap.xml`, host: PUBLIC_ORIGIN };
}
