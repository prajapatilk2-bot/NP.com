"use client";

import { useEffect, useState } from "react";
import { useToast } from "@/context/ToastContext";
import { Button } from "@/components/ui/Button";
import { DataTable } from "@/components/ui/DataTable";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { Input } from "@/components/ui/FormField";
import { RefreshCw } from "lucide-react";
import { listMembershipSubscriptions, cancelMembershipSubscription, renewMembershipSubscription } from "@/lib/api/memberships";
import { unwrap } from "@/lib/api/client";
import type { MembershipSubscription } from "@/types/api";

export function MembershipSubscribersList() {
  const { addToast } = useToast();
  const [subs, setSubs] = useState<MembershipSubscription[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toCancel, setToCancel] = useState<MembershipSubscription | null>(null);
  const [toRenew, setToRenew] = useState<MembershipSubscription | null>(null);

  useEffect(() => {
    load();
  }, []);

  async function load() {
    try {
      setLoading(true);
      const data = await unwrap(listMembershipSubscriptions({ page: 1, limit: 100 }));
      setSubs(data.data);
    } catch (e: any) {
      setError(e.message);
      addToast(e.message || "Failed to load subscribers", "error");
    } finally {
      setLoading(false);
    }
  }

  async function handleCancel(sub: MembershipSubscription) {
    try {
      await unwrap(cancelMembershipSubscription(sub.id, { refund: false }));
      addToast("Subscription cancelled", "success");
      await load();
    } catch (e: any) {
      addToast(e.message || "Failed to cancel", "error");
    }
  }

  async function handleRenew(sub: MembershipSubscription) {
    try {
      await unwrap(renewMembershipSubscription(sub.id));
      addToast("Subscription renewed", "success");
      await load();
    } catch (e: any) {
      addToast(e.message || "Failed to renew", "error");
    }
  }

  const columns = [
    { header: "Customer", accessorKey: "customerName", cell: ({ row }: any) => <div className="flex items-center gap-2"><span className="font-semibold text-secondary">{row.original.customerName}</span><span className="text-xs font-mono text-zinc-400">{row.original.customerEmail}</span></div> },
    { header: "Plan", accessorKey: "planName", cell: ({ row }: any) => <span className="text-zinc-600">{row.original.planName}</span> },
    { header: "Start", accessorKey: "startDate", cell: ({ row }: any) => <span className="text-zinc-600">{new Date(row.original.startDate).toLocaleDateString()}</span> },
    { header: "Ends", accessorKey: "endDate", cell: ({ row }: any) => row.original.endDate ? <span className="text-zinc-600">{new Date(row.original.endDate).toLocaleDateString()}</span> : <span className="text-zinc-400">Ongoing</span> },
    { header: "Status", accessorKey: "isActive", cell: ({ row }: any) => <StatusBadge status={row.original.isActive ? "ACTIVE" : "INACTIVE"} label={row.original.isActive ? "Active" : "Inactive"} /> },
    { header: "Auto-Renew", accessorKey: "autoRenew", cell: ({ row }: any) => row.original.autoRenew ? <span className="text-xs text-success">Yes</span> : <span className="text-xs text-zinc-400">No</span> },
    { header: "", accessorKey: "actions", enableSorting: false, cell: ({ row }: any) => {
        const sub = row.original;
        return (
          <div className="flex justify-end gap-1">
            {!sub.autoRenew && (
              <button type="button" className="text-sm text-primary hover:underline" onClick={() => handleRenew(sub)}>Renew</button>
            )}
            <button type="button" className="text-sm text-error hover:underline" onClick={() => handleCancel(sub)}>Cancel</button>
          </div>
        );
      } },
  ];

  return (
    <>
      <PageHeader title="Members" subtitle="Manage membership subscriptions" />
      <div className="mt-6 card overflow-hidden">
        {loading ? (
          <div className="p-6 text-center text-zinc-500">Loading subscribers…</div>
        ) : error ? (
          <div className="p-6 text-center text-error">{error}</div>
        ) : subs.length === 0 ? (
          <div className="p-12 text-center"><p className="text-zinc-500">No members yet. Customers can subscribe from the memberships page.</p></div>
        ) : (
          <DataTable
            columns={columns}
            data={subs}
            loading={false}
            getRowId={(s) => s.id}
            emptyTitle="No members"
            emptyText="No active membership subscriptions."
          />
        )}
      </div>
    </>
  );
}
