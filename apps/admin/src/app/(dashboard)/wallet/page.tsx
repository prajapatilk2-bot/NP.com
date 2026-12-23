import type { Metadata } from "next";
import { WalletView } from "@/components/wallet/WalletView";

export const metadata: Metadata = { title: "NutroPact Cash" };
export default function Page() { return <WalletView />; }
