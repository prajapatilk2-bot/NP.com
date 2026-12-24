"use client";

import { useEffect, useState } from "react";
import { useToast } from "@/context/ToastContext";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { DataTable } from "@/components/ui/DataTable";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { Switch } from "@/components/ui/Switch";
import { Input } from "@/components/ui/FormField";
import Link from "next/link";
import { Trash2, Plus, RefreshCw } from "lucide-react";
import { listMembershipPlans, createMembershipPlan, updateMembershipPlan, deleteMembershipPlan, getMembershipStats } from "@/lib/api/memberships";
import { unwrap } from "@/lib/api/client";
import type { MembershipPlan } from "@/types/api";
import { cn } from "@/lib/cn";

export function MembershipPlansList() {
  const { addToast } = useToast();
  const [plans, setPlans] = useState<MembershipPlan[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<MembershipPlan | null>(null);
  const [toToggle, setToToggle] = useState<{ plan: MembershipPlan; checked: boolean } | null>(null);
  const [stats, setStats] = useState<{ activePlans: number; totalSubscribers: number } | null>(null);

  useEffect(() => {
    load();
  }, []);

  async function load() {
    try {
      setLoading(true);
      const [plansData, statsData] = await Promise.all([
        unwrap(listMembershipPlans({ page: 1, limit: 100 })),
        unwrap(getMembershipStats()),
      ]);
      setPlans(plansData.data);
      setStats(statsData);
    } catch (e: any) {
      setError(e.message);
      addToast(e.message || "Failed to load plans", "error");
    } finally {
      setLoading(false);
    }
  }

  async function handleToggle(plan: MembershipPlan, checked: boolean) {
    setToToggle({ plan, checked });
    try {
      await unwrap(updateMembershipPlan(plan.id, { isActive: checked }));
      addToast(`Plan ${checked ? "activated" : "deactivated"}`, "success");
      await load();
    } catch (e: any) {
      addToast(e.message || "Failed to update plan", "error");
      await load();
    } finally {
      setToToggle(null);
    }
  }

  async function handleDelete() {
    if (!toDelete) return;
    try {
      await unwrap(deleteMembershipPlan(toDelete.id));
      addToast("Plan deleted", "success");
      await load();
    } catch (e: any) {
      addToast(e.message || "Failed to delete plan", "error");
    } finally {
      setToDelete(null);
    }
  }

  const columns = [
    { header: "Plan", accessorKey: "name", cell: ({ row }: any) => <div className="flex items-center gap-2"><span className="font-semibold text-secondary">{row.original.name}</span><span className="text-xs font-mono text-zinc-400">/{row.original.slug}</span></div> },
    { header: "Price", accessorKey: "price", cell: ({ row }: any) => <span className="font-medium text-secondary">₹{row.original.price}</span> },
    { header: "Duration", accessorKey: "durationMonths", cell: ({ row }: any) => <span className="text-zinc-600">{row.original.durationMonths} month{row.original.durationMonths !== 1 ? "s" : ""}</span> },
    { header: "Subscribers", accessorKey: "subscriberCount", cell: ({ row }: any) => <span className="text-zinc-600">{row.original.subscriberCount ?? 0}</span> },
    { header: "Active", accessorKey: "isActive", cell: ({ row }: any) => {
        const plan = row.original;
        return (
          <Switch
            checked={plan.isActive}
            onCheckedChange={(v) => handleToggle(plan, v)}
            disabled={toToggle?.plan?.id === plan.id}
          />
        );
      } },
    { header: "", accessorKey: "actions", enableSorting: false, cell: ({ row }: any) => (
      <div className="flex justify-end gap-1">
        <Link href={`/memberships/plans/${row.original.id}/edit`} className="text-sm text-primary hover:underline" aria-label={`Edit ${row.original.name}`}>Edit</Link>
        <button type="button" className="text-sm text-error hover:underline" onClick={() => setToDelete(row.original)}>Delete</button>
      </div>
    )},
  ];

  return (
    <>
      <PageHeader title="Membership Plans" subtitle="Create and manage membership plans" actions={
        <div className="flex items-center gap-2">
          <Button asChild><Link href="/memberships/new"><Plus className="mr-2 h-4 w-4" /> New Plan</Link></Button>
        </div>
      } />
      {stats && (
        <div className="grid gap-4 md:grid-cols-4">
          <div className="card p-4"><p className="text-xs font-semibold text-zinc-500 uppercase">Total Plans</p><p className="font-display text-2xl font-extrabold text-secondary">{plans.length}</p></div>
          <div className="card p-4"><p className="text-xs font-semibold text-zinc-500 uppercase">Active Plans</p><p className="font-display text-2xl font-extrabold text-secondary">{stats?.activePlans ?? 0}</p></div>
          <div className="card p-4"><p className="text-xs font-semibold text-zinc-500 uppercase">Members</p><p className="font-display text-2xl font-extrabold text-secondary">{stats?.totalSubscribers ?? 0}</p></div>
          <div className="card p-4"><p className="text-xs font-semibold text-zinc-500 uppercase">New this month</p><p className="font-display text-2xl font-extrabold text-secondary">0</p></div>
        </div>
      )}
      <div className="mt-6 card overflow-hidden">
        {loading ? (
          <div className="p-6 text-center text-zinc-500">Loading plans…</div>
        ) : error ? (
          <div className="p-6 text-center text-error">{error}</div>
        ) : plans.length === 0 ? (
          <div className="p-12 text-center"><p className="text-zinc-500">No plans yet. Create your first membership plan.</p></div>
        ) : (
          <DataTable
            columns={columns}
            data={plans}
            loading={false}
            getRowId={(p) => p.id}
            emptyTitle="No plans"
            emptyText="Create a membership plan to get started."
          />
        )}
      </div>
      <ConfirmDialog
        open={!!toDelete}
        onOpenChange={(o) => !o && setToDelete(null)}
        destructive
        title="Delete plan?"
        confirmLabel="Delete"
        description={<>“{toDelete?.name}” will be removed. Active subscribers will lose access.</>}
        onConfirm={handleDelete}
      />
    </>
  );
}
