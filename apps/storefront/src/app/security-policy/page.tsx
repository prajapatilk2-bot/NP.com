import type { Metadata } from "next";
import { Breadcrumb } from "@/components/ui/Breadcrumb";

export const metadata: Metadata = {
  title: "Security Policy — Responsible Disclosure",
  description: "How to report a security vulnerability to NutroPact. We respond within 48 hours and will not take legal action against good-faith researchers.",
  alternates: { canonical: "/security-policy" },
};

export default function SecurityPolicyPage() {
  return (
    <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
      <Breadcrumb items={[{ label: "Home", href: "/" }, { label: "Security Policy" }]} />
      <h1 className="mb-2 mt-4 font-display text-3xl font-extrabold text-secondary">Security Policy</h1>
      <p className="text-zinc-600">Responsible disclosure — last reviewed {new Date().getFullYear()}.</p>
      <div className="mt-6 space-y-4 leading-7 text-zinc-700">
        <p>We take the security of our customers&apos; data seriously. If you believe you have found a security vulnerability in any NutroPact website, API or app, we want to hear about it so we can fix it quickly.</p>
        <h2 className="pt-2 text-xl font-bold text-secondary">How to report</h2>
        <p>Email <a className="text-primary underline" href="mailto:security@nutropact.com">security@nutropact.com</a> with a description of the issue, the steps to reproduce it, and the potential impact. Proof-of-concept code or screenshots help. Please do not include real customer data. Our machine-readable contact details are at <a className="text-primary underline" href="/.well-known/security.txt">/.well-known/security.txt</a>.</p>
        <h2 className="pt-2 text-xl font-bold text-secondary">What to expect</h2>
        <ul className="ml-5 list-disc space-y-1">
          <li>We will acknowledge your report within <strong>48 hours</strong>.</li>
          <li>We will keep you updated while we investigate and tell you when it is fixed.</li>
          <li>With your permission we are happy to credit you once the issue is resolved.</li>
        </ul>
        <h2 className="pt-2 text-xl font-bold text-secondary">Our commitment</h2>
        <p>We will not take legal action against researchers who act in <strong>good faith</strong>: who make a genuine effort to avoid privacy violations, data destruction and service disruption, only interact with accounts they own, give us reasonable time to fix the issue before disclosing it publicly, and do not exploit the issue beyond what is needed to demonstrate it.</p>
        <h2 className="pt-2 text-xl font-bold text-secondary">Out of scope</h2>
        <ul className="ml-5 list-disc space-y-1">
          <li>Denial-of-service or volumetric attacks, spam, and social engineering of our staff or customers.</li>
          <li>Physical attacks and attacks on third-party services we use (report those to the vendor).</li>
          <li>Reports from automated scanners without a demonstrated impact.</li>
        </ul>
      </div>
    </div>
  );
}
