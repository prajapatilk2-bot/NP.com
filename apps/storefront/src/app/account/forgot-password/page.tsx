import type { Metadata } from "next";
import { Suspense } from "react";
import { ForgotPasswordForm } from "@/components/account/AuthForms";

export const metadata: Metadata = { title: "Forgot Password", robots: { index: false, follow: false } };

export default function Page() {
  return <Suspense fallback={null}><ForgotPasswordForm /></Suspense>;
}
