import type { Metadata } from "next";
import { Suspense } from "react";
import { RegisterForm } from "@/components/account/AuthForms";
import { getSignupConfig } from "@/lib/api/signup";

export const metadata: Metadata = { title: "Create Account", robots: { index: false, follow: false } };
export const revalidate = 300;

export default async function Page() {
  // Optional: if the API is unreachable the built-in fields still work.
  const config = (await getSignupConfig().catch(() => null))?.data ?? null;
  return <Suspense fallback={null}><RegisterForm config={config} /></Suspense>;
}
