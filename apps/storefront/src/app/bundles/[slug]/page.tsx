import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AddBundleButton } from "@/components/product/AddBundleButton";
import { Badge } from "@/components/ui/Badge";
import { Breadcrumb } from "@/components/ui/Breadcrumb";
import { SafeImage } from "@/components/ui/SafeImage";
import { getBundle } from "@/lib/api/promotions";
import { formatINR } from "@/lib/format";

export const revalidate = 60;

export async function generateMetadata({ params }: { params: { slug: string } }): Promise<Metadata> {
  const { data: b } = await getBundle(params.slug);
  if (!b) return { title: "Bundle not found", robots: { index: false } };
  return { title: b.name, description: b.description ?? `${b.name} — save ${b.savingsPercent}% when you buy these together.` };
}

const imgUrl = (i: { url: string } | string | null) => (typeof i === "string" ? i : i?.url ?? null);

export default async function BundlePage({ params }: { params: { slug: string } }) {
  const { data: b, error } = await getBundle(params.slug);
  if (!b) {
    if (error?.status === 404) notFound();
    throw new Error(error?.message ?? "Could not load bundle");
  }
  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <Breadcrumb items={[{ label: "Home", href: "/" }, { label: "Bundles", href: "/products" }, { label: b.name }]} />
      <div className="mt-6 space-y-6">
        <div>
          <h1 className="font-display text-3xl font-extrabold text-secondary">{b.name}</h1>
          {b.description && <p className="mt-2 max-w-2xl text-zinc-600">{b.description}</p>}
        </div>
        <ul className="grid gap-4 sm:grid-cols-2">
          {b.items.map((i) => (
            <li key={i.id} className="card flex gap-3 p-3">
              <Link href={`/products/${i.productSlug}`} className="relative h-24 w-24 shrink-0 overflow-hidden rounded-xl bg-zinc-50"><SafeImage src={imgUrl(i.image)} alt={i.productName} fill sizes="96px" className="object-cover" /></Link>
              <div className="min-w-0 flex-1">
                <Link href={`/products/${i.productSlug}`} className="line-clamp-2 font-semibold text-secondary hover:text-primary">{i.productName}</Link>
                <p className="text-sm text-zinc-500">{i.variantName} × {i.quantity}</p>
                <p className="mt-1 text-sm text-zinc-600">{formatINR(i.lineMrp)}</p>
              </div>
            </li>
          ))}
        </ul>
        <div className="card flex flex-wrap items-center justify-between gap-4 p-5">
          <div className="space-y-1">
            <div className="flex flex-wrap items-baseline gap-3">
              <span className="text-3xl font-bold text-secondary">{formatINR(b.bundlePrice)}</span>
              {b.savings > 0 && <span className="text-lg text-zinc-400 line-through">{formatINR(b.mrpTotal)}</span>}
              {b.savings > 0 && <Badge variant="sale">SAVE {b.savingsPercent}%</Badge>}
            </div>
            {b.savings > 0 && <p className="text-sm font-medium text-success">You save {formatINR(b.savings)} vs buying separately</p>}
            {!b.inStock && <p className="text-sm font-medium text-error">One or more items are out of stock right now.</p>}
          </div>
          <AddBundleButton bundleId={b.id} disabled={!b.inStock} />
        </div>
      </div>
    </div>
  );
}
