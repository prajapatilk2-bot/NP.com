import type { Metadata } from "next";
import { Suspense } from "react";
import { VerifyPhoneForm } from "@/components/account/AuthForms";

export const metadata: Metadata = { title: "Verify phone", robots: { index: false, follow: false } };

export default function Page() {
  return <Suspense fallback={null}><VerifyPhoneForm /></Suspense>;
}
