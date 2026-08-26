"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import type { AnalyticsPageName } from "../services/productAnalyticsTypes";
import { trackProductEvent } from "../utils/productAnalytics";

function pageName(pathname: string): AnalyticsPageName | null {
  if (pathname === "/") return "landing";
  if (pathname === "/start") return "new_study";
  if (pathname === "/dashboard") return "dashboard";
  if (pathname === "/lecture/new") return "new_study";
  if (pathname.startsWith("/lecture/")) return "lecture_workspace";
  if (pathname === "/review") return "review";
  if (pathname === "/progress") return "progress";
  if (pathname === "/pricing" || pathname === "/plans") return "pricing";
  if (pathname === "/invite") return "invite";
  if (pathname.startsWith("/settings")) return "settings";
  if (pathname === "/adaptive") return "adaptive";
  if (pathname === "/mistakes") return "mistakes";
  if (pathname.startsWith("/study-plan")) return "study_plan";
  return null;
}

export function RouteAnalytics() {
  const pathname = usePathname();
  useEffect(() => {
    const page = pageName(pathname);
    if (page) trackProductEvent("page_viewed", { pageName: page });
  }, [pathname]);
  return null;
}
