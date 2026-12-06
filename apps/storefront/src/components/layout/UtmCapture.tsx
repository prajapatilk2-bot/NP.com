"use client";

import { useEffect } from "react";
import { captureUtm } from "@/lib/utm";

/** Mounted once in the root layout: stores utm_* params from the landing URL. Renders nothing. */
export function UtmCapture() {
  useEffect(() => { captureUtm(); }, []);
  return null;
}
