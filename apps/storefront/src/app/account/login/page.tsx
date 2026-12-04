import type { Metadata } from "next";
import { Suspense } from "react";
import { LoginForm } from "@/components/account/AuthForms";

export const metadata: Metadata = { title: "Sign In", robots: { index: false, follow: false } };

export default function Page() {
  return <Suspense fallback={null}><LoginForm /></Suspense>;
}
