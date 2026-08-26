import type { MetadataRoute } from "next";
import { PUBLIC_PAGE_LIST } from "./utils/publicContent.ts";
import { PUBLIC_ORIGIN } from "./utils/seo.ts";

export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();
  return [{ url: PUBLIC_ORIGIN, lastModified: now, changeFrequency: "weekly", priority: 1 }, { url: `${PUBLIC_ORIGIN}/pricing`, lastModified: now, changeFrequency: "monthly", priority: .75 }, ...PUBLIC_PAGE_LIST.map((page) => ({ url: `${PUBLIC_ORIGIN}${page.path}`, lastModified: now, changeFrequency: "monthly" as const, priority: page.key === "features" || page.key === "study-tools" ? .8 : .7 }))];
}
