import type { Metadata } from "next";
import { Suspense } from "react";
import { RegisterForm } from "@/components/account/AuthForms";

export const metadata: Metadata = { title: "Create Account", robots: { index: false, follow: false } };

export default function Page() {
  return <Suspense fallback={null}><RegisterForm /></Suspense>;
}
