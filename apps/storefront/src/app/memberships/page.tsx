import type { Metadata } from "next";
import Link from "next/link";
import { Crown, ShieldCheck, Truck, Wallet, Zap } from "lucide-react";
import { Breadcrumb } from "@/components/ui/Breadcrumb";
import { getMembershipPlans } from "@/lib/api/cms";
import { getSeoSettings } from "@/lib/api/seo";
import { buildMetadata } from "@/lib/seo";
import { formatINR } from "@/lib/format";
import { organizationSchema } from "@/lib/structured-data";

export const revalidate = 3600;

export async function generateMetadata(): Promise<Metadata> {
  const seo = await getSeoSettings();
  return buildMetadata({
    title: "Membership Plans",
    description: "Become a NutroPact member. Unlock exclusive member pricing, free products and premium benefits.",
    url: `${seo["general.storefront_url"]}/memberships`,
    settings: seo,
  });
}

export default async function MembershipsPage() {
  const seo = await getSeoSettings();
  const { data } = await getMembershipPlans();
  const plans = data ?? [];
  const activePlans = plans.filter((p) => p.isActive);

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
      {organizationSchema(seo)}
      <Breadcrumb items={[{ label: "Home", href: "/" }, { label: "Membership" }]} />
      <h1 className="mt-4 font-display text-4xl font-extrabold text-secondary">NutroPact Membership</h1>
      <p className="mt-2 text-zinc-600">
        Join our membership program and unlock exclusive benefits — member pricing on all products, free products for members, early access to launches and priority support.
      </p>

      {/* Benefits overview */}
      <section className="mt-12 grid gap-4 sm:grid-cols-3" aria-labelledby="benefits-h">
        <h2 id="benefits-h" className="font-display text-2xl font-bold text-secondary">Why become a member?</h2>
        <div className="card p-5">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary"><ShieldCheck className="h-6 w-6" /></span>
          <h3 className="mt-3 font-display text-lg font-bold text-secondary">Member Pricing</h3>
          <p className="mt-1 text-sm text-zinc-600">Get discounted member prices on select products across the store.</p>
        </div>
        <div className="card p-5">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary"><Truck className="h-6 w-6" /></span>
          <h3 className="mt-3 font-display text-lg font-bold text-secondary">Free Products</h3>
          <p className="mt-1 text-sm text-zinc-600">Selected products are free for members during promotional windows.</p>
        </div>
        <div className="card p-5">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary"><Zap className="h-6 w-6" /></span>
          <h3 className="mt-3 font-display text-lg font-bold text-secondary">Early Access</h3>
          <p className="mt-1 text-sm text-zinc-600">Get first dibs on new launches and limited-edition drops.</p>
        </div>
      </section>

      {/* Plans */}
      <section className="mt-14" aria-labelledby="plans-h">
        <h2 id="plans-h" className="font-display text-2xl font-bold text-secondary">Choose your plan</h2>
        <p className="mt-2 text-zinc-600">All plans auto-renew unless cancelled. Cancel anytime.</p>
        <div className="mt-8 grid gap-6 sm:grid-cols-3">
          {activePlans.length > 0 ? (
            activePlans.map((plan) => (
              <div key={plan.id} className="card p-6 rounded-2xl relative {plan.brandingColor ? 'ring-2 ring-' + plan.brandingColor : ''}">
                {plan.brandingColor && (
                  <div className="absolute -top-3 left-3 h-6 w-6 rounded-full" style={{ backgroundColor: plan.brandingColor }} />
                )}
                <h3 className="font-display text-xl font-bold text-secondary">{plan.name}</h3>
                <div className="mt-2 flex items-baseline gap-1">
                  <span className="font-display text-3xl font-extrabold text-secondary">₹{plan.price}</span>
                  <span className="text-sm text-zinc-500"> / {plan.durationMonths} month{plan.durationMonths !== 1 ? "s" : ""}</span>
                </div>
                <p className="mt-3 text-sm text-zinc-600">{plan.welcomeMessage || "Unlock exclusive member benefits."}</p>
                <div className="mt-4 space-y-2">
                  {plan.benefits.map((b, i) => (
                    <div key={i} className="flex items-start gap-2 text-sm">
                      <span className="text-primary shrink-0">✓</span>
                      <span className="text-zinc-700">{b.label || b.type}</span>{b.value && <span className="text-zinc-500 ml-1">({b.value})</span>}
                    </div>
                  ))}
                </div>
                <Link href={`/memberships/${plan.slug}`} className="mt-6 inline-flex h-11 items-center justify-center rounded-xl bg-primary px-5 text-sm font-semibold text-white">Become a Member</Link>
              </div>
            ))
          ) : (
            <div className="card p-12 text-center"><p className="text-zinc-500">No membership plans available yet.</p></div>
          )}
        </div>
      </section>

      <div className="mt-12 flex flex-wrap gap-3">
        <Link href="/products" className="btn-primary inline-flex h-11 items-center rounded-xl px-5 text-sm font-semibold">Shop all products</Link>
        <Link href="/contact" className="inline-flex h-11 items-center rounded-xl border border-zinc-300 px-5 text-sm font-semibold text-secondary hover:bg-zinc-50">Contact us</Link>
      </div>
    </div>
  );
}
