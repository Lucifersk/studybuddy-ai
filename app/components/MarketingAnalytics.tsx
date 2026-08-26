"use client";

import { useEffect } from "react";
import { trackProductEvent } from "../utils/productAnalytics";

type Props = { pageKey: string; pageType?: "marketing" | "seo_tool" | "public_share" };

export function MarketingAnalytics({ pageKey, pageType = "marketing" }: Props) {
  useEffect(() => {
    const event = pageType === "seo_tool" ? "seo_tool_page_viewed" : pageType === "public_share" ? "public_share_viewed" : "marketing_page_viewed";
    trackProductEvent(event, { marketingPageKey: pageKey });
    function clicked(clickEvent: MouseEvent) {
      const target = clickEvent.target instanceof Element ? clickEvent.target.closest<HTMLElement>("[data-marketing-cta]") : null;
      if (!target) return;
      trackProductEvent(pageType === "public_share" ? "public_share_cta_clicked" : "marketing_cta_clicked", {
        marketingPageKey: pageKey,
        marketingCta: target.dataset.marketingCta,
      });
    }
    document.addEventListener("click", clicked);
    return () => document.removeEventListener("click", clicked);
  }, [pageKey, pageType]);
  return null;
}

