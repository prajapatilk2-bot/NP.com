"use client";

import type { ColumnDef } from "@tanstack/react-table";
import Link from "next/link";
import { useState } from "react";
import { DataTable } from "@/components/ui/DataTable";
import { DateRangePicker, emptyRange, rangeToIso, type DateRange } from "@/components/ui/DateRangePicker";
import { Input, Select } from "@/components/ui/FormField";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { usePaged } from "@/hooks/usePaged";
import { getSecurityAuditLog, type SecurityEvent } from "@/lib/api/security";
import { formatDateTime } from "@/lib/format";

const EVENTS = ["LOGIN_SUCCESS", "LOGIN_FAILED", "LOGIN_ATTEMPT_LOCKED", "ACCOUNT_LOCKED", "ACCOUNT_UNLOCKED", "IP_BLOCKED", "RATE_LIMIT_HIT", "SETTING_READ", "SETTING_WRITE", "2FA_SETUP", "2FA_DISABLED", "TOTP_VERIFY_FAIL", "ADMIN_ACTION", "ADMIN_API_CALL", "WEBHOOK_SIGNATURE_FAIL", "SSRF_BLOCKED", "OPEN_REDIRECT_BLOCKED", "INVALID_TOKEN", "PASSWORD_CHANGED", "IDOR_ATTEMPT"];

const columns: ColumnDef<SecurityEvent>[] = [
  { header: "Time", accessorKey: "createdAt", cell: ({ row }) => formatDateTime(row.original.createdAt) },
  { header: "Severity", accessorKey: "severity", cell: ({ row }) => <StatusBadge status={row.original.severity} /> },
  { header: "Event", accessorKey: "event", cell: ({ row }) => <span className="font-mono text-xs font-semibold">{row.original.event}</span> },
  { header: "Actor", id: "actor", accessorFn: (e) => e.actor ?? "—" },
  { header: "IP", id: "ip", accessorFn: (e) => e.ip ?? "—" },
  { header: "Key", id: "key", accessorFn: (e) => e.key ?? "—" },
];

export function SecurityAuditLogView() {
  const [range, setRange] = useState<DateRange>(emptyRange);
  const t = usePaged<SecurityEvent, { event: string; severity: string; actor: string; dateFrom: string; dateTo: string }>("security-audit", (q) => getSecurityAuditLog({ page: q.page, limit: q.limit, event: q.event || undefined, severity: q.severity || undefined, actor: q.actor || undefined, dateFrom: q.dateFrom || undefined, dateTo: q.dateTo || undefined }), { event: "", severity: "", actor: "", dateFrom: "", dateTo: "" });
  return (
    <>
      <PageHeader title="Security audit log" subtitle="Append-only record of security events" actions={<Link href="/security" className="text-sm text-primary underline">← Security</Link>} />
      <DataTable columns={columns} data={t.rows} loading={t.loading} error={t.error} getRowId={(e) => e.id} pagination={{ page: t.page, totalPages: t.totalPages, total: t.total, onPageChange: t.setPage }} emptyTitle="No security events"
        renderExpanded={(e) => <pre className="max-h-64 overflow-auto rounded-lg bg-secondary p-3 text-xs text-zinc-100">{JSON.stringify({ actorType: e.actorType, userAgent: e.userAgent, metadata: e.metadata }, null, 2)}</pre>}
        toolbar={<>
          <Select aria-label="Event" value={t.filters.event} onChange={(e) => t.setFilter("event", e.target.value)} className="w-52"><option value="">All events</option>{EVENTS.map((e) => <option key={e} value={e}>{e}</option>)}</Select>
          <Select aria-label="Severity" value={t.filters.severity} onChange={(e) => t.setFilter("severity", e.target.value)} className="w-40"><option value="">All severities</option><option value="CRITICAL">Critical</option><option value="WARN">Warning</option><option value="INFO">Info</option></Select>
          <div className="w-52"><Input aria-label="Actor" placeholder="Actor (email / id)" value={t.filters.actor} onChange={(e) => t.setFilter("actor", e.target.value)} /></div>
          <DateRangePicker value={range} onChange={(r) => { setRange(r); const i = rangeToIso(r); t.setFilter("dateFrom", i.from ?? ""); t.setFilter("dateTo", i.to ?? ""); }} />
        </>} />
    </>
  );
}
