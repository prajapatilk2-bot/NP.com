import type { Metadata } from "next";
import { Suspense } from "react";
import { VerifyEmailForm } from "@/components/account/AuthForms";

export const metadata: Metadata = { title: "Verify email", robots: { index: false, follow: false } };

export default function Page() {
  return <Suspense fallback={null}><VerifyEmailForm /></Suspense>;
}
