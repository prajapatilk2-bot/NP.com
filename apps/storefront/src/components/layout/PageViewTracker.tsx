"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { track } from "@/lib/analytics";

export function PageViewTracker() {
  const pathname = usePathname();
  useEffect(() => {
    track("PAGE_VIEW", { path: pathname, referrer: document.referrer || undefined });
  }, [pathname]);
  return null;
}
