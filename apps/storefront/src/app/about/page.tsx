import type { Metadata } from "next";
import Link from "next/link";
import { FlaskConical, ShieldCheck, Wallet } from "lucide-react";
import { Breadcrumb } from "@/components/ui/Breadcrumb";
import { getSeoSettings } from "@/lib/api/seo";
import { buildMetadata } from "@/lib/seo";
import { organizationSchema } from "@/lib/structured-data";

export const revalidate = 3600;

export async function generateMetadata(): Promise<Metadata> {
  const seo = await getSeoSettings();
  return buildMetadata({
    title: "About Us",
    description: "Learn about NutroPact's mission to deliver premium, lab-tested sports nutrition to athletes and health-conscious people across India.",
    url: `${seo["general.storefront_url"]}/about`,
    settings: seo,
  });
}

const FEATURES = [
  { icon: ShieldCheck, title: "Quality", text: "Every batch is made to international standards and tested before it reaches you." },
  { icon: FlaskConical, title: "Purity", text: "Clean formulas with clearly labelled ingredients and lab reports on every product page." },
  { icon: Wallet, title: "Value", text: "Premium nutrition at honest, competitive prices with fast delivery across India." },
];

export default async function AboutPage() {
  const seo = await getSeoSettings();
  return (
    <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
      {organizationSchema(seo)}
      <Breadcrumb items={[{ label: "Home", href: "/" }, { label: "About Us" }]} />
      <h1 className="mt-4 font-display text-4xl font-extrabold text-secondary">About NutroPact</h1>

      <section className="mt-8" aria-labelledby="who-h">
        <h2 id="who-h" className="font-display text-2xl font-bold text-secondary">Who We Are</h2>
        <p className="mt-3 text-zinc-700">NutroPact is a premium sports nutrition brand based in India. We make protein powders, pre-workouts, mass gainers, vitamins and wellness supplements for athletes, gym enthusiasts and anyone serious about their health.</p>
        <p className="mt-3 text-zinc-700">We started with a simple frustration: too many supplements make big promises and hide the details. We build products we would want to use ourselves, and we show you exactly what is inside.</p>
      </section>

      <section className="mt-10 rounded-2xl bg-secondary p-8 text-white" aria-labelledby="mission-h">
        <h2 id="mission-h" className="font-display text-2xl font-bold">Our Mission</h2>
        <p className="mt-3 text-zinc-200">To make high-quality sports nutrition accessible to every Indian athlete, built on three promises: <span className="font-semibold text-primary">quality</span> in every batch, <span className="font-semibold text-primary">transparency</span> about what goes into it, and <span className="font-semibold text-primary">results</span> you can feel in your training.</p>
      </section>

      <section className="mt-10" aria-labelledby="why-h">
        <h2 id="why-h" className="font-display text-2xl font-bold text-secondary">Why NutroPact</h2>
        <ul className="mt-5 grid gap-4 sm:grid-cols-3">
          {FEATURES.map((f) => (
            <li key={f.title} className="card p-5">
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary"><f.icon className="h-6 w-6" aria-hidden /></span>
              <h3 className="mt-3 font-display text-lg font-bold text-secondary">{f.title}</h3>
              <p className="mt-1 text-sm text-zinc-600">{f.text}</p>
            </li>
          ))}
        </ul>
      </section>

      <div className="mt-10 flex flex-wrap gap-3">
        <Link href="/products" className="btn-primary inline-flex h-11 items-center rounded-xl px-5 text-sm font-semibold">Shop all products</Link>
        <Link href="/contact" className="inline-flex h-11 items-center rounded-xl border border-zinc-300 px-5 text-sm font-semibold text-secondary hover:bg-zinc-50">Contact us</Link>
      </div>
    </div>
  );
}
