"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { getRecoSettings, type RecoSettings } from "@/lib/api/recommendations";

/** `null` while loading; all placements default to enabled if the settings can't be fetched. */
const Ctx = createContext<RecoSettings | null>(null);
const ALL_ON: RecoSettings = { "recommendations.show_on_pdp": true, "recommendations.show_on_cart": true, "recommendations.show_on_homepage": true, "recommendations.show_post_purchase": true };

export function RecoSettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<RecoSettings | null>(null);
  useEffect(() => { let on = true; void getRecoSettings().then((s) => { if (on) setSettings(s ?? ALL_ON); }); return () => { on = false; }; }, []);
  return <Ctx.Provider value={settings}>{children}</Ctx.Provider>;
}
export const useRecoSettings = () => useContext(Ctx);
