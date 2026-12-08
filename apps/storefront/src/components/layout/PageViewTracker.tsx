"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { track, trackCampaignClick } from "@/lib/analytics";

export function PageViewTracker() {
  const pathname = usePathname();
  useEffect(() => {
    track("PAGE_VIEW", { path: pathname, referrer: document.referrer || undefined });
    // Ad landing: ?np_cid=<campaign>&np_crid=<creative>&np_pl=<platform> marks this visit as a campaign click (once per session + campaign).
    try {
      const sp = new URLSearchParams(window.location.search);
      const cid = sp.get("np_cid");
      if (cid && cid.length <= 64) {
        const seen = `np_click_seen_${cid}`;
        if (!window.sessionStorage.getItem(seen)) {
          window.sessionStorage.setItem(seen, "1");
          trackCampaignClick(cid, (sp.get("np_crid") ?? "").slice(0, 64), (sp.get("np_pl") ?? "INTERNAL").toUpperCase().slice(0, 20));
        }
      }
    } catch { /* never affects the page */ }
  }, [pathname]);
  // Heartbeat: a visitor who stays on one page (reading, watching) would otherwise drop out of the admin "live" view after 5 minutes.
  // Only fires while the tab is visible, so background tabs do not keep a session alive or pile up events.
  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState === "visible") track("PAGE_VIEW", { path: pathname, heartbeat: true });
    }, 2 * 60 * 1000);
    return () => clearInterval(id);
  }, [pathname]);
  return null;
}
