import type { Metadata } from "next";
import { TwoFactorSetupView } from "@/components/security/TwoFactorSetup";

export const metadata: Metadata = { title: "Two-factor authentication" };
export default function Page() { return <TwoFactorSetupView />; }
