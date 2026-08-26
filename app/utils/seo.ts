import type { Metadata } from "next";

export const PUBLIC_ORIGIN = "https://studybuddy-ai.sk8235499.chatgpt.site";
export const OG_IMAGE = `${PUBLIC_ORIGIN}/og.png`;

export function publicMetadata(input: { title: string; description: string; path: string; noIndex?: boolean }): Metadata {
  const canonical = new URL(input.path, PUBLIC_ORIGIN).toString();
  return {
    title: input.title,
    description: input.description,
    alternates: { canonical },
    ...(input.noIndex ? { robots: { index: false, follow: false, nocache: true } } : {}),
    openGraph: {
      title: input.title,
      description: input.description,
      type: "website",
      url: canonical,
      siteName: "Buddy AI",
      images: [{ url: OG_IMAGE, width: 1792, height: 896, alt: "Buddy AI study tools" }],
    },
    twitter: { card: "summary_large_image", title: input.title, description: input.description, images: [OG_IMAGE] },
  };
}

export const PRIVATE_ROBOTS: Metadata = { robots: { index: false, follow: false, nocache: true } };
