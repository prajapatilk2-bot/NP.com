import type { ReactNode } from "react";
import { PromotionsNav } from "@/components/promotions/PromotionsNav";

export default function PromotionsLayout({ children }: { children: ReactNode }) {
  return <><PromotionsNav />{children}</>;
}
