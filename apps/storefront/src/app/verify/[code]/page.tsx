import type { Metadata } from "next";
import { ShieldCheck, ShieldX, AlertTriangle, Clock } from "lucide-react";

interface VerifyResult {
  result: "AUTHENTIC" | "ALREADY_VERIFIED" | "SUSPICIOUS" | "EXPIRED" | "INVALID";
}

async function verifyCode(code: string): Promise<VerifyResult> {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api";
  const res = await fetch(`${apiUrl}/public/product-auth/verify`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code }),
    cache: "no-store",
  });
  if (!res.ok) return { result: "INVALID" };
  return res.json() as Promise<VerifyResult>;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ code: string }>;
}): Promise<Metadata> {
  const { code } = await params;
  return { title: `Verify Code — ${code}` };
}

const STATES = {
  AUTHENTIC: {
    icon: ShieldCheck,
    iconClass: "text-green-500",
    title: "Product Authenticated",
    message: "This product is genuine and has passed our authenticity check.",
    bg: "bg-green-50",
    border: "border-green-200",
  },
  ALREADY_VERIFIED: {
    icon: ShieldCheck,
    iconClass: "text-yellow-500",
    title: "Already Verified",
    message: "This code has already been verified. If you just received this product, please contact support.",
    bg: "bg-yellow-50",
    border: "border-yellow-200",
  },
  SUSPICIOUS: {
    icon: AlertTriangle,
    iconClass: "text-red-500",
    title: "Suspicious Activity Detected",
    message: "This code appears to have been used from a different location. This product may be counterfeit — please contact our support team immediately.",
    bg: "bg-red-50",
    border: "border-red-200",
  },
  EXPIRED: {
    icon: Clock,
    iconClass: "text-orange-500",
    title: "Code Expired",
    message: "This authentication code has expired. Products should be used before the expiry date on the packaging.",
    bg: "bg-orange-50",
    border: "border-orange-200",
  },
  INVALID: {
    icon: ShieldX,
    iconClass: "text-gray-500",
    title: "Code Not Recognised",
    message: "This code could not be verified. Please check the code and try again, or contact our support team.",
    bg: "bg-gray-50",
    border: "border-gray-200",
  },
};

export default async function VerifyCodePage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  const result = await verifyCode(decodeURIComponent(code));
  const state = STATES[result.result] ?? STATES.INVALID;
  const Icon = state.icon;

  return (
    <main className="flex min-h-[60vh] items-center justify-center px-4">
      <div className={`w-full max-w-md rounded-2xl border p-8 text-center ${state.bg} ${state.border}`}>
        <Icon className={`mx-auto mb-4 h-16 w-16 ${state.iconClass}`} />
        <h1 className="mb-2 text-2xl font-bold">{state.title}</h1>
        <p className="mb-4 text-sm text-gray-600">{state.message}</p>
        <p className="font-mono text-xs text-gray-400 break-all">Code: {decodeURIComponent(code)}</p>

        <div className="mt-6 flex flex-col gap-2">
          <a
            href="/verify"
            className="rounded-lg border border-current px-4 py-2 text-sm font-medium hover:opacity-80"
          >
            Verify Another Code
          </a>
          {(result.result === "SUSPICIOUS" || result.result === "ALREADY_VERIFIED") && (
            <a
              href="/contact"
              className="rounded-lg bg-gray-900 px-4 py-2 text-sm font-medium text-white hover:bg-gray-700"
            >
              Contact Support
            </a>
          )}
        </div>
      </div>
    </main>
  );
}
