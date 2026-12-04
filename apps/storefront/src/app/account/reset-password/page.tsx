import type { Metadata } from "next";
import { Suspense } from "react";
import { ResetPasswordForm } from "@/components/account/AuthForms";

export const metadata: Metadata = { title: "Reset Password", robots: { index: false, follow: false } };

export default function Page() {
  return <Suspense fallback={null}><ResetPasswordForm /></Suspense>;
}
