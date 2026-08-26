import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { headers } from "next/headers";
import "./globals.css";
import { RouteAnalytics } from "./components/RouteAnalytics";
import { OG_IMAGE, PUBLIC_ORIGIN } from "./utils/seo";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export async function generateMetadata(): Promise<Metadata> {
  const host = ((await headers()).get("host") || "").toLowerCase();
  const productionHost = new URL(PUBLIC_ORIGIN).host;
  const title = "Buddy AI — Turn notes into active recall";
  const description = "Create focused flashcards, quizzes and review sessions from your notes, PDFs and lectures.";
  return { metadataBase: new URL(PUBLIC_ORIGIN), title, description, icons: { icon: "/favicon.svg", shortcut: "/favicon.svg" }, robots: host === productionHost ? { index: true, follow: true } : { index: false, follow: false, nocache: true }, alternates: { canonical: PUBLIC_ORIGIN }, openGraph: { title, description, type: "website", url: PUBLIC_ORIGIN, siteName: "Buddy AI", images: [{ url: OG_IMAGE, width: 1792, height: 896, alt: "Buddy AI study tools" }] }, twitter: { card: "summary_large_image", title, description, images: [OG_IMAGE] } };
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body className={`${geistSans.variable} ${geistMono.variable} antialiased`}><RouteAnalytics />{children}</body></html>;
}
