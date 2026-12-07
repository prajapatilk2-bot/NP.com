"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import useSWR from "swr";
import { Button } from "@/components/ui/Button";
import { PageHeader } from "@/components/ui/PageHeader";
import { Spinner } from "@/components/ui/Spinner";
import { useToast } from "@/context/ToastContext";
import { unwrap } from "@/lib/api/client";
import { createPromo, getPromo, updatePromo, type PromoKind, type PromoRow } from "@/lib/api/promotions";

/** Loads the row for edit mode (`id` undefined = create) and renders the form through `children(initial)`. */
export function PromoFormPage<T extends PromoRow>({ kind, id, singular, children }: { kind: PromoKind; id?: string; singular: string; children: (initial: T | null, frame: FrameApi) => ReactNode }) {
  const { data, error, isLoading } = useSWR(id ? [`promo-${kind}`, id] : null, () => unwrap(getPromo<T>(kind, id!)), { revalidateOnFocus: false });
  const { addToast } = useToast();
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  if (id && isLoading) return <div className="flex justify-center py-16"><Spinner /></div>;
  if (id && (error || !data)) return <p className="rounded-lg bg-error/10 p-4 text-sm text-red-700">{(error as Error | undefined)?.message ?? `${singular} not found`}</p>;

  const api: FrameApi = {
    saving, formError,
    async submit(body) {
      setFormError(null); setSaving(true);
      const r = id ? await updatePromo(kind, id, body) : await createPromo(kind, body);
      setSaving(false);
      if (r.error) { setFormError(r.error.message); addToast(r.error.message, "error"); return; }
      addToast(`${singular} saved`, "success");
      router.push(`/promotions/${kind}`);
    },
    fail: (m) => { setFormError(m); },
  };
  return (
    <>
      <PageHeader title={id ? `Edit ${singular.toLowerCase()}` : `New ${singular.toLowerCase()}`} actions={<Button asChild variant="outline"><Link href={`/promotions/${kind}`}>← Back</Link></Button>} />
      {children(data ?? null, api)}
    </>
  );
}

export interface FrameApi { saving: boolean; formError: string | null; submit: (body: Record<string, unknown>) => Promise<void>; fail: (message: string) => void }

export function FormCard({ onSubmit, api, children, submitLabel = "Save" }: { onSubmit: (e: FormEvent) => void; api: FrameApi; children: ReactNode; submitLabel?: string }) {
  return (
    <form onSubmit={onSubmit} noValidate className="max-w-3xl space-y-4 rounded-xl border border-zinc-200 bg-white p-5">
      {children}
      {api.formError && <p role="alert" className="rounded-lg bg-error/10 p-3 text-sm text-red-700">{api.formError}</p>}
      <div className="flex justify-end"><Button type="submit" loading={api.saving}>{submitLabel}</Button></div>
    </form>
  );
}
