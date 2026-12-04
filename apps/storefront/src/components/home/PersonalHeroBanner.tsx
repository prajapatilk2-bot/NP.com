"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import type { Banner } from "@/types/api";
import { HeroBanner } from "./HeroBanner";

/**
 * The page itself is statically cached and anonymous. For a signed-in customer this re-fetches the banners with their token, so a
 * banner targeted at one of their segments (the API returns those first) replaces the generic one. Any failure keeps the server banner.
 */
export function PersonalHeroBanner({ initial }: { initial: Banner | null }) {
  const { user } = useAuth();
  const [banner, setBanner] = useState<Banner | null>(initial);
  useEffect(() => {
    if (!user) { setBanner(initial); return; }
    let on = true;
    void import("@/lib/api/client").then(({ apiFetch }) => apiFetch<Banner[]>("/cms/banners", { cache: "no-store" })).then((r) => { if (on && r.data?.[0]) setBanner(r.data[0]); });
    return () => { on = false; };
  }, [user, initial]);
  return <HeroBanner banner={banner} />;
}
