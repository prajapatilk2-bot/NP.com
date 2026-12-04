"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { Activity, CheckCircle2, MessageCircle, Target, Users } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import useSWR from "swr";
import { RequireRole } from "@/components/RequireRole";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { DataTable } from "@/components/ui/DataTable";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatCard } from "@/components/ui/StatCard";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { useToast } from "@/context/ToastContext";
import { getAutomationStats, listWorkflows, setWorkflowStatus, TRIGGERS, type WorkflowRow } from "@/lib/api/automation";
import { unwrap } from "@/lib/api/client";
import { formatDateTime, statusLabel } from "@/lib/format";

export function AutomationDashboard() {
  const { addToast } = useToast();
  const stats = useSWR("automation-stats", () => unwrap(getAutomationStats()), { revalidateOnFocus: false });
  const list = useSWR("automation-workflows", () => unwrap(listWorkflows()), { revalidateOnFocus: false });
  const [toggle, setToggle] = useState<WorkflowRow | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const triggerLabel = (t: string) => TRIGGERS.find((x) => x.value === t)?.label ?? statusLabel(t);

  const columns: ColumnDef<WorkflowRow>[] = [
    { header: "Name", accessorKey: "name", cell: ({ row }) => <Link href={`/automation/workflows/${row.original.id}`} className="font-semibold text-primary hover:underline">{row.original.name}</Link> },
    { header: "Trigger", accessorKey: "triggerType", cell: ({ row }) => triggerLabel(row.original.triggerType) },
    { header: "Status", accessorKey: "status", cell: ({ row }) => <StatusBadge status={row.original.status} label={statusLabel(row.original.status)} /> },
    { header: "Enrolled", accessorKey: "enrolledCount" },
    { header: "Conversion", accessorKey: "conversionRate", cell: ({ row }) => (row.original.goalEventType ? `${row.original.conversionRate}%` : "—") },
    { header: "Last fired", accessorKey: "lastFiredAt", cell: ({ row }) => (row.original.lastFiredAt ? formatDateTime(row.original.lastFiredAt) : "Never") },
    {
      header: "", id: "actions", enableSorting: false,
      cell: ({ row }) => {
        const w = row.original;
        return (
          <div className="flex justify-end gap-2">
            <RequireRole role={["ADMIN"]}>
              {w.status !== "ARCHIVED" && <Button variant="outline" size="sm" loading={busyId === w.id} disabled={busyId === w.id} onClick={() => setToggle(w)}>{w.status === "ACTIVE" ? "Pause" : "Activate"}</Button>}
            </RequireRole>
            <Button asChild variant="outline" size="sm"><Link href={`/automation/workflows/${w.id}`}>Edit</Link></Button>
          </div>
        );
      },
    },
  ];

  const refresh = () => Promise.all([list.mutate(), stats.mutate()]);
  const s = stats.data;
  return (
    <>
      <PageHeader title="Automation" subtitle="WhatsApp marketing workflows. Messages are only sent to customers who explicitly opted in to WhatsApp."
        actions={<><Button asChild variant="outline"><Link href="/automation/whatsapp">WhatsApp settings</Link></Button><RequireRole role={["ADMIN", "MANAGER"]}><Button asChild><Link href="/automation/workflows/new">New Workflow</Link></Button></RequireRole></>} />
      <div className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard icon={Activity} label="Active workflows" value={s?.activeWorkflows ?? 0} loading={stats.isLoading} />
        <StatCard icon={Users} label="Enrolled today" value={s?.enrolledToday ?? 0} loading={stats.isLoading} />
        <StatCard icon={MessageCircle} label="Messages sent today" value={s?.messagesSentToday ?? 0} loading={stats.isLoading} />
        <StatCard icon={Target} label="Avg conversion rate" value={`${s?.avgConversionRate ?? 0}%`} loading={stats.isLoading} />
        <StatCard icon={CheckCircle2} label="Goals achieved today" value={s?.goalAchievementsToday ?? 0} loading={stats.isLoading} />
      </div>
      <DataTable columns={columns} data={list.data ?? []} loading={list.isLoading} error={list.error ? (list.error as Error).message : null} getRowId={(w) => w.id}
        emptyTitle="No workflows yet" emptyText="Create a workflow to start automating WhatsApp messages." />
      <ConfirmDialog open={!!toggle} onOpenChange={(o) => !o && setToggle(null)} title={toggle?.status === "ACTIVE" ? "Pause this workflow?" : "Activate this workflow?"} confirmLabel={toggle?.status === "ACTIVE" ? "Pause" : "Activate"}
        description={toggle?.status === "ACTIVE" ? <>In-flight enrollments of “{toggle?.name}” will exit at their next step and no new customers will be enrolled.</> : <>“{toggle?.name}” will start enrolling customers and sending WhatsApp messages to those who opted in. Requires WhatsApp to be configured.</>}
        onConfirm={async () => {
          if (!toggle) return;
          setBusyId(toggle.id);
          const r = await setWorkflowStatus(toggle.id, toggle.status === "ACTIVE" ? "paused" : "active");
          setBusyId(null);
          if (r.error) { addToast(r.error.message, "error"); return; }
          addToast(toggle.status === "ACTIVE" ? "Workflow paused" : "Workflow activated", "success");
          await refresh();
        }} />
    </>
  );
}
