import type { Metadata } from "next";
import { Mail, MapPin, Phone } from "lucide-react";
import { ContactForm } from "@/components/ContactForm";
import { Breadcrumb } from "@/components/ui/Breadcrumb";
import { getSeoSettings } from "@/lib/api/seo";
import { buildMetadata } from "@/lib/seo";
import { jsonLdScript } from "@/lib/structured-data";

export const revalidate = 3600;

export async function generateMetadata(): Promise<Metadata> {
  const seo = await getSeoSettings();
  return buildMetadata({
    title: "Contact Us",
    description: "Get in touch with the NutroPact team for order help, product questions or feedback.",
    url: `${seo["general.storefront_url"]}/contact`,
    settings: seo,
  });
}

export default async function ContactPage() {
  const seo = await getSeoSettings();
  const email = seo["general.company_email"]; const phone = seo["general.company_phone"]; const address = seo["general.company_address"];
  const url = `${seo["general.storefront_url"]}/contact`;
  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
      {jsonLdScript({
        "@context": "https://schema.org", "@type": "ContactPage", name: "Contact NutroPact", url,
        mainEntity: { "@type": "Organization", name: seo["general.company_name"], url: seo["general.storefront_url"], contactPoint: { "@type": "ContactPoint", contactType: "customer service", ...(email ? { email } : {}), ...(phone ? { telephone: phone } : {}) } },
      }, "ld-contact")}
      <Breadcrumb items={[{ label: "Home", href: "/" }, { label: "Contact Us" }]} />
      <h1 className="mt-4 font-display text-4xl font-extrabold text-secondary">Contact Us</h1>
      <p className="mt-2 max-w-2xl text-zinc-600">Questions about an order, a product or anything else? Send us a message and we&apos;ll get back to you.</p>

      <div className="mt-8 grid gap-8 lg:grid-cols-5">
        <div className="lg:col-span-3"><ContactForm /></div>
        <aside className="space-y-4 lg:col-span-2" aria-label="Contact details">
          {email && <div className="card flex items-start gap-3 p-5"><Mail className="mt-0.5 h-5 w-5 text-primary" aria-hidden /><div><p className="text-sm font-semibold text-secondary">Email</p><a href={`mailto:${email}`} className="text-sm text-zinc-600 hover:text-primary">{email}</a></div></div>}
          {phone && <div className="card flex items-start gap-3 p-5"><Phone className="mt-0.5 h-5 w-5 text-primary" aria-hidden /><div><p className="text-sm font-semibold text-secondary">Phone</p><a href={`tel:${phone}`} className="text-sm text-zinc-600 hover:text-primary">{phone}</a></div></div>}
          {address && <div className="card flex items-start gap-3 p-5"><MapPin className="mt-0.5 h-5 w-5 text-primary" aria-hidden /><div><p className="text-sm font-semibold text-secondary">Address</p><p className="whitespace-pre-line text-sm text-zinc-600">{address}</p></div></div>}
        </aside>
      </div>
    </div>
  );
}
