"use client";

import { useEffect, useState } from "react";
import useSWR from "swr";
import { RequireRole } from "@/components/RequireRole";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/FormField";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/Tabs";
import { useToast } from "@/context/ToastContext";
import { ADMIN_ROLES } from "@/hooks/useAdminRole";
import { unwrap } from "@/lib/api/client";
import { getSettings, updateSettings } from "@/lib/api/settings";
import type { SettingsMap } from "@/types/api";

/** Secrets come back from the API as "••••••••" + last 4 characters — never the real value. */
const isMasked = (v: string | undefined) => !!v && v.startsWith("••");
const FIELDS: Record<string, { key: string; label: string; type?: string; secret?: boolean; hint?: string }[]> = {
  store: [{ key: "store.name", label: "Store name" }, { key: "store.currency", label: "Currency", hint: "e.g. INR" }, { key: "store.support_email", label: "Support email", type: "email" }, { key: "store.support_phone", label: "Support phone", type: "tel" }, { key: "store.logo_url", label: "Logo URL", type: "url" }],
  shipping: [{ key: "shipping.flat_rate", label: "Flat rate (₹)", type: "number", hint: "Charged below the free-shipping threshold. Leave blank for free shipping." }, { key: "shipping.free_above", label: "Free shipping above (₹)", type: "number" }],
  payment: [{ key: "payment.razorpay_key_id", label: "Razorpay Key ID" }, { key: "payment.razorpay_key_secret", label: "Razorpay Key Secret", secret: true }, { key: "payment.razorpay_webhook_secret", label: "Razorpay Webhook Secret", secret: true }],
};

function SettingsForm() {
  const { addToast } = useToast();
  const { data, error, isLoading, mutate } = useSWR("settings", () => unwrap(getSettings()), { revalidateOnFocus: false });
  const [form, setForm] = useState<SettingsMap>({});
  const [saving, setSaving] = useState<string | null>(null);
  useEffect(() => { if (data) setForm(data); }, [data]);

  if (isLoading) return <Skeleton className="h-64" />;
  if (error || !data) return <p role="alert" className="text-error">{(error as Error | undefined)?.message ?? "Couldn't load settings"}</p>;

  // Each tab saves only its own keys. Secrets are write-only: the field shows a mask and is only sent once edited.
  const save = async (tab: string) => {
    setSaving(tab);
    const values: SettingsMap = {};
    for (const f of FIELDS[tab]!) if ((form[f.key] ?? "") !== (data[f.key] ?? "")) values[f.key] = form[f.key] ?? "";
    if (Object.keys(values).length === 0) { setSaving(null); addToast("Nothing to save", "info"); return; }
    const r = await updateSettings(values);
    setSaving(null);
    if (r.error) addToast(r.error.message, "error"); else { addToast("Settings saved", "success"); await mutate(r.data, { revalidate: false }); setForm(r.data); }
  };

  return (
    <Tabs defaultValue="store">
      <TabsList><TabsTrigger value="store">Store</TabsTrigger><TabsTrigger value="shipping">Shipping</TabsTrigger><TabsTrigger value="payment">Payment</TabsTrigger></TabsList>
      {Object.keys(FIELDS).map((tab) => (
        <TabsContent key={tab} value={tab}>
          <form className="card max-w-xl space-y-4 p-5" autoComplete="off" onSubmit={(e) => { e.preventDefault(); void save(tab); }}>
            {FIELDS[tab]!.map((f) => (
              <Input key={f.key} label={f.label} hint={f.secret ? (data[f.key] ? "A value is saved. Type a new one to replace it; it is never shown." : "Not set. Write-only field.") : f.hint}
                type={f.secret && !isMasked(form[f.key]) ? "password" : f.type ?? "text"} autoComplete={f.secret ? "new-password" : "off"} inputMode={f.type === "number" ? "decimal" : undefined} min={f.type === "number" ? 0 : undefined}
                value={form[f.key] ?? ""} placeholder={f.secret && isMasked(data[f.key]) ? "Enter new value to update" : undefined}
                onFocus={f.secret ? () => { if (isMasked(form[f.key])) setForm({ ...form, [f.key]: "" }); } : undefined}
                onBlur={f.secret ? () => { if (form[f.key] === "" && isMasked(data[f.key])) setForm({ ...form, [f.key]: data[f.key] as string }); } : undefined}
                onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} />
            ))}
            {tab === "payment" && <p className="text-xs text-zinc-500">TODO: the payment service still reads Razorpay credentials from server environment variables; values saved here are stored but not yet used by it.</p>}
            <Button type="submit" loading={saving === tab}>Save {tab} settings</Button>
          </form>
        </TabsContent>
      ))}
    </Tabs>
  );
}

export function SettingsView() {
  return (
    <>
      <PageHeader title="Settings" subtitle="Store, shipping and payment configuration" />
      <RequireRole role={ADMIN_ROLES} fallback={<p className="text-zinc-500">You don&apos;t have access to Settings.</p>}><SettingsForm /></RequireRole>
    </>
  );
}
