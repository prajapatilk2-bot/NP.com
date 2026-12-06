"use client";

import { ShieldAlert, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import useSWR from "swr";
import { RequireRole } from "@/components/RequireRole";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input, Select } from "@/components/ui/FormField";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { useToast } from "@/context/ToastContext";
import { ADMIN_ROLES } from "@/hooks/useAdminRole";
import { unwrap } from "@/lib/api/client";
import { getSecurityDashboard, unblockIp, unlockAccount } from "@/lib/api/security";
import { formatDateTime } from "@/lib/format";

const Card = ({ title, children, right }: { title: string; children: React.ReactNode; right?: React.ReactNode }) => (
  <section className="rounded-2xl border border-zinc-200 bg-white p-5">
    <div className="mb-3 flex items-center justify-between gap-2"><h2 className="font-display text-base font-bold text-secondary">{title}</h2>{right}</div>
    {children}
  </section>
);

export function SecurityDashboardView() {
  const toast = useToast();
  const [severity, setSeverity] = useState("");
  const [email, setEmail] = useState("");
  const [confirm, setConfirm] = useState<null | { kind: "account" | "ip"; value: string }>(null);
  const { data, error, isLoading, mutate } = useSWR(["security-dashboard", severity], () => unwrap(getSecurityDashboard(severity || undefined)), { refreshInterval: 30_000 });

  const run = async () => {
    if (!confirm) return;
    const r = confirm.kind === "account" ? await unlockAccount(confirm.value) : await unblockIp(confirm.value);
    if (r.error) { toast.addToast(r.error.status === 403 ? "2FA verification required — sign in with 2FA enabled to use security actions." : r.error.message, "error"); return; }
    toast.addToast(confirm.kind === "account" ? "Account unlocked" : "IP unblocked", "success");
    if (confirm.kind === "account") setEmail("");
    await mutate();
  };

  return (
    <>
      <PageHeader title="Security" subtitle="2FA, security events, lockouts and blocked IPs" actions={<Button asChild variant="outline"><Link href="/security/audit-log">Full audit log</Link></Button>} />
      {error && <p role="alert" className="mb-4 text-sm text-error">Could not load security data: {error.message}</p>}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Two-factor authentication">
          {isLoading ? <Skeleton className="h-16" /> : data?.twoFaEnabled ? (
            <div className="flex items-start gap-3"><ShieldCheck className="h-6 w-6 shrink-0 text-success" aria-hidden /><div><p className="font-semibold text-secondary">Enabled</p><Link href="/security/2fa" className="text-sm text-primary underline">Manage / reset 2FA</Link></div></div>
          ) : (
            <div className="flex items-start gap-3"><ShieldAlert className="h-6 w-6 shrink-0 text-warning" aria-hidden /><div><p className="font-semibold text-secondary">Not enabled</p><p className="text-sm text-zinc-600">Protect your account with an authenticator app.</p><Link href="/security/2fa" className="text-sm text-primary underline">Set up 2FA</Link></div></div>
          )}
        </Card>
        <Card title="Locked accounts">
          {isLoading ? <Skeleton className="h-16" /> : (data?.lockedAccounts.length ?? 0) === 0 ? <p className="text-sm text-zinc-500">No accounts are locked.</p> : (
            <ul className="space-y-2">{data!.lockedAccounts.map((a) => (
              <li key={a.email} className="flex items-center justify-between gap-2 text-sm"><span className="min-w-0 truncate" title={a.email}>{a.email}<span className="ml-2 text-xs text-zinc-500">until {a.lockedUntil ? formatDateTime(a.lockedUntil) : "—"}</span></span>
                <RequireRole role={ADMIN_ROLES}><Button size="sm" variant="outline" onClick={() => setConfirm({ kind: "account", value: a.email })}>Unlock</Button></RequireRole></li>
            ))}</ul>
          )}
        </Card>
        <Card title="Blocked IPs">
          {isLoading ? <Skeleton className="h-16" /> : (data?.blockedIps.length ?? 0) === 0 ? <p className="text-sm text-zinc-500">No IPs are blocked.</p> : (
            <ul className="space-y-2">{data!.blockedIps.map((b) => (
              <li key={b.ip} className="flex items-center justify-between gap-2 text-sm"><span className="font-mono text-xs">{b.ip}<span className="ml-2 font-sans text-zinc-500">{Math.ceil(b.expiresInSeconds / 60)} min left</span></span>
                <RequireRole role={ADMIN_ROLES}><Button size="sm" variant="outline" onClick={() => setConfirm({ kind: "ip", value: b.ip })}>Unblock</Button></RequireRole></li>
            ))}</ul>
          )}
        </Card>
      </div>

      <RequireRole role={ADMIN_ROLES}>
        <div className="mt-4"><Card title="Unlock an account">
          <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); if (email.trim()) setConfirm({ kind: "account", value: email.trim().toLowerCase() }); }}>
            <div className="w-72 max-w-full"><Input label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="user@example.com" /></div>
            <Button type="submit" disabled={!email.trim()}>Unlock account</Button>
          </form>
          <p className="mt-2 text-xs text-zinc-500">Requires a session verified with 2FA.</p>
        </Card></div>
      </RequireRole>

      <div className="mt-4">
        <Card title="Last 20 security events" right={
          <Select aria-label="Severity" value={severity} onChange={(e) => setSeverity(e.target.value)} className="w-40"><option value="">All severities</option><option value="CRITICAL">Critical</option><option value="WARN">Warning</option><option value="INFO">Info</option></Select>}>
          {isLoading ? <div className="space-y-2">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-8" />)}</div> : (data?.recent.length ?? 0) === 0 ? (
            <EmptyState icon={ShieldCheck} heading="No security events" subtext="Nothing matches this filter yet." />
          ) : (
            <div className="overflow-x-auto"><table className="w-full text-left text-sm">
              <thead className="text-xs uppercase text-zinc-500"><tr><th className="py-2 pr-3">Time</th><th className="pr-3">Severity</th><th className="pr-3">Event</th><th className="pr-3">Actor</th><th>IP</th></tr></thead>
              <tbody>{data!.recent.map((e) => (
                <tr key={e.id} className="border-t border-zinc-100"><td className="whitespace-nowrap py-2 pr-3 text-zinc-600">{formatDateTime(e.createdAt)}</td><td className="pr-3"><StatusBadge status={e.severity} /></td><td className="pr-3 font-mono text-xs font-semibold">{e.event}</td><td className="max-w-[16rem] truncate pr-3" title={e.actor ?? ""}>{e.actor ?? "—"}</td><td className="font-mono text-xs">{e.ip ?? "—"}</td></tr>
              ))}</tbody>
            </table></div>
          )}
        </Card>
      </div>

      <ConfirmDialog open={!!confirm} onOpenChange={(o) => !o && setConfirm(null)} title={confirm?.kind === "ip" ? "Unblock this IP?" : "Unlock this account?"} confirmLabel={confirm?.kind === "ip" ? "Unblock" : "Unlock"}
        description={confirm ? <>This will {confirm.kind === "ip" ? "remove the block on" : "clear the lockout for"} <strong>{confirm.value}</strong>. The action is recorded in the security audit log.</> : null} onConfirm={run} />
    </>
  );
}
