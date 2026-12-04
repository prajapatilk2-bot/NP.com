"use client";

import { MapPin } from "lucide-react";
import { useState } from "react";
import useSWR from "swr";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/context/ToastContext";
import { createAddress, deleteAddress, getAddresses, setDefaultAddress, updateAddress } from "@/lib/api/customers";
import type { Address, AddressInput } from "@/types/api";
import { AddressForm } from "./AddressForm";

export function AddressesView() {
  const { addToast } = useToast();
  const { data, error, mutate, isLoading } = useSWR<Address[]>("addresses", async () => {
    const r = await getAddresses();
    if (r.error) throw new Error(r.error.message);
    return r.data;
  });
  const [editing, setEditing] = useState<Address | "new" | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const save = async (v: AddressInput) => {
    setFormError(null);
    const r = editing === "new" ? await createAddress(v) : await updateAddress((editing as Address).id, v);
    if (r.error) { setFormError(r.error.message); return; }
    addToast("Address saved", "success");
    setEditing(null);
    await mutate();
  };
  const act = async (id: string, fn: () => Promise<{ error: { message: string } | null }>) => {
    setBusyId(id);
    const r = await fn();
    setBusyId(null);
    if (r.error) addToast(r.error.message, "error"); else await mutate();
  };

  return (
    <div>
      <div className="mb-6 flex items-center justify-between"><h1 className="font-display text-2xl font-extrabold text-secondary">Addresses</h1>{!editing && <Button size="sm" onClick={() => { setFormError(null); setEditing("new"); }}>Add address</Button>}</div>
      {editing && <div className="card mb-6 p-5"><AddressForm key={editing === "new" ? "new" : editing.id} defaultValues={editing === "new" ? undefined : { ...editing, addressLine2: editing.addressLine2 ?? "" }} submitLabel="Save address" onSubmit={save} onCancel={() => setEditing(null)} error={formError} /></div>}
      {error ? <p className="text-sm text-zinc-500">Couldn&apos;t load addresses.</p> : isLoading ? <Skeleton className="h-32 w-full rounded-xl" /> : !data || data.length === 0 ? (!editing && <EmptyState icon={MapPin} heading="No saved addresses" subtext="Add one for faster checkout." />) : (
        <ul className="grid gap-4 sm:grid-cols-2">{data.map((a) => (
          <li key={a.id} className="card space-y-1 p-4 text-sm">
            <p className="font-semibold text-secondary">{a.firstName} {a.lastName} {a.isDefault && <span className="ml-1 rounded bg-primary/10 px-1.5 py-0.5 text-xs text-primary">Default</span>}</p>
            <p>{a.addressLine1}{a.addressLine2 ? `, ${a.addressLine2}` : ""}</p><p>{a.city}, {a.state} {a.pincode}</p><p>{a.phone}</p>
            <div className="flex flex-wrap gap-2 pt-2">
              <Button size="sm" variant="outline" disabled={busyId === a.id} onClick={() => { setFormError(null); setEditing(a); }}>Edit</Button>
              {!a.isDefault && <Button size="sm" variant="outline" loading={busyId === a.id} disabled={busyId === a.id} onClick={() => act(a.id, () => setDefaultAddress(a.id))}>Make default</Button>}
              <Button size="sm" variant="ghost" disabled={busyId === a.id} onClick={() => window.confirm("Delete this address?") && void act(a.id, () => deleteAddress(a.id))}>Delete</Button>
            </div>
          </li>
        ))}</ul>
      )}
    </div>
  );
}
