"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { Copy } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import useSWR from "swr";
import { RequireRole } from "@/components/RequireRole";
import { Button } from "@/components/ui/Button";
import { DataTable } from "@/components/ui/DataTable";
import { Input, Select } from "@/components/ui/FormField";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { useToast } from "@/context/ToastContext";
import { unwrap } from "@/lib/api/client";
import { getSettings, updateSettings } from "@/lib/api/settings";
import { getWhatsAppStatus, listWhatsAppMessages, listWhatsAppTemplates, testWhatsApp, type WhatsAppMessageRow } from "@/lib/api/whatsapp";
import { formatDateTime, statusLabel } from "@/lib/format";

/** Secrets come back from the API as "••••••••" + last 4 characters — never the real value. */
const isMasked = (v: string | undefined) => !!v && v.startsWith("••");
const API_URL = (process.env.NEXT_PUBLIC_ADMIN_API_URL || "http://localhost:3001/api/v1").replace(/\/$/, "");
const WEBHOOK_URL = `${API_URL}/whatsapp/webhook`;
const FIELDS = [
  { key: "whatsapp.phone_number_id", label: "Phone Number ID", secret: false },
  { key: "whatsapp.access_token", label: "Access Token", secret: true },
  { key: "whatsapp.business_account_id", label: "Business Account ID", secret: false },
  { key: "whatsapp.app_secret", label: "App Secret", secret: true, hint: "Meta App → Settings → Basic. Used to verify webhook signatures; without it delivery receipts are ignored." },
] as const;

const cols: ColumnDef<WhatsAppMessageRow>[] = [
  { header: "Time", accessorKey: "createdAt", cell: ({ row }) => formatDateTime(row.original.createdAt) },
  { header: "Customer", accessorKey: "customerName" },
  { header: "Phone", accessorKey: "phone" },
  { header: "Template", accessorKey: "templateName" },
  { header: "Status", accessorKey: "status", cell: ({ row }) => <StatusBadge status={row.original.status} label={statusLabel(row.original.status)} /> },
  { header: "Error", accessorKey: "errorMessage", cell: ({ row }) => <span className="block max-w-[16rem] truncate text-error" title={row.original.errorMessage ?? ""}>{row.original.errorMessage ?? ""}</span> },
];

export function WhatsAppSettings() {
  const { addToast } = useToast();
  const settings = useSWR("settings", () => unwrap(getSettings()), { revalidateOnFocus: false });
  const status = useSWR("wa-status", () => unwrap(getWhatsAppStatus()), { revalidateOnFocus: false });
  const templates = useSWR("wa-templates", () => unwrap(listWhatsAppTemplates()), { revalidateOnFocus: false });
  const messages = useSWR("wa-messages", () => unwrap(listWhatsAppMessages({ page: 1, limit: 100 })), { revalidateOnFocus: false });
  const [form, setForm] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [freshToken, setFreshToken] = useState<string | null>(null); // shown once, then gone
  const [testPhone, setTestPhone] = useState("");
  const [testTpl, setTestTpl] = useState("");
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => { if (settings.data) setForm(settings.data); }, [settings.data]);
  useEffect(() => { if (!testTpl && templates.data?.[0]) setTestTpl(templates.data[0].name); }, [templates.data, testTpl]);

  const copy = async (text: string) => { try { await navigator.clipboard.writeText(text); addToast("Copied", "success"); } catch { addToast("Couldn't copy — select the text manually", "error"); } };

  const save = async () => {
    const data = settings.data;
    if (!data) return;
    const values: Record<string, string> = {};
    for (const f of FIELDS) if ((form[f.key] ?? "") !== (data[f.key] ?? "")) values[f.key] = (form[f.key] ?? "").trim();
    let token: string | null = null;
    if (!data["whatsapp.webhook_verify_token"]) { token = crypto.randomUUID(); values["whatsapp.webhook_verify_token"] = token; } // generated once, on first save
    if (!Object.keys(values).length) { addToast("Nothing to save", "info"); return; }
    setSaving(true);
    const r = await updateSettings(values);
    setSaving(false);
    if (r.error) { addToast(r.error.message, "error"); return; }
    if (token) setFreshToken(token);
    addToast("WhatsApp settings saved", "success");
    await settings.mutate(r.data, { revalidate: false });
    setForm(r.data);
    await status.mutate();
  };

  const sendTest = async () => {
    setTesting(true); setTestResult(null);
    const r = await testWhatsApp(testPhone.trim(), testTpl);
    setTesting(false);
    if (r.error) setTestResult({ ok: false, text: r.error.message });
    else setTestResult(r.data.success ? { ok: true, text: `Sent (Meta message ${r.data.metaMessageId ?? "accepted"}).` } : { ok: false, text: r.data.error ?? "Send failed" });
    await messages.mutate();
  };

  const s = status.data;
  return (
    <RequireRole role={["ADMIN"]} fallback={<p className="text-zinc-500">You don’t have access to WhatsApp settings.</p>}>
      <PageHeader title="WhatsApp Business" subtitle="Cloud API credentials, webhook and message log"
        actions={<><span className={`rounded-full px-3 py-1 text-sm font-semibold ${s?.configured ? "bg-success/10 text-green-700" : "bg-zinc-100 text-zinc-600"}`} role="status">{status.isLoading ? "…" : s?.configured ? "Configured" : "Not configured"}</span><Button asChild variant="outline"><Link href="/automation">Back</Link></Button></>} />
      <div className="mb-5 grid gap-3 sm:grid-cols-3">
        {([["Sent today", s?.messagesSentToday], ["Failed today", s?.failedToday], ["Delivery rate", s ? `${s.deliveryRate}%` : undefined]] as const).map(([l, v]) => <div key={l} className="card p-3"><p className="text-xs text-zinc-500">{l}</p>{status.isLoading ? <Skeleton className="mt-1 h-7 w-16" /> : <p className="font-display text-xl font-extrabold text-secondary">{v ?? 0}</p>}</div>)}
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <div className="space-y-5">
          {settings.isLoading ? <Skeleton className="h-72" /> : settings.error || !settings.data ? <p role="alert" className="text-error">{(settings.error as Error | undefined)?.message ?? "Couldn't load settings"}</p> : ((data) => (
            <form className="card space-y-4 p-5" autoComplete="off" onSubmit={(e) => { e.preventDefault(); void save(); }}>
              <h2 className="font-display text-lg font-bold">Credentials</h2>
              {FIELDS.map((f) => (
                <Input key={f.key} label={f.label} type={f.secret && !isMasked(form[f.key]) ? "password" : "text"} autoComplete="off" hint={"hint" in f ? f.hint : f.secret ? "Write-only. Leave as is to keep the saved value." : undefined}
                  value={form[f.key] ?? ""} placeholder={f.secret && isMasked(data[f.key]) ? "Enter new value to update" : undefined}
                  onFocus={f.secret ? () => { if (isMasked(form[f.key])) setForm({ ...form, [f.key]: "" }); } : undefined}
                  onBlur={f.secret ? () => { if (form[f.key] === "" && isMasked(data[f.key])) setForm({ ...form, [f.key]: data[f.key] as string }); } : undefined}
                  onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} />
              ))}
              <p className="text-xs text-zinc-500">Webhook verify token: {data["whatsapp.webhook_verify_token"] ? "set (hidden)" : "will be generated when you save"}.</p>
              <Button type="submit" loading={saving} disabled={saving}>Save</Button>
            </form>
          ))(settings.data)}

          {freshToken && (
            <div role="status" className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm">
              <p className="font-semibold text-amber-800">Webhook verify token — copy it now, it won’t be shown again</p>
              <div className="mt-2 flex items-center gap-2"><code className="flex-1 break-all rounded bg-white p-2 font-mono text-xs">{freshToken}</code><Button type="button" variant="outline" size="sm" onClick={() => void copy(freshToken)} aria-label="Copy verify token"><Copy className="h-4 w-4" /></Button></div>
              <Button type="button" variant="outline" size="sm" className="mt-2" onClick={() => setFreshToken(null)}>I’ve saved it</Button>
            </div>
          )}

          <div className="card space-y-3 p-5">
            <h2 className="font-display text-lg font-bold">Webhook</h2>
            <div className="flex items-center gap-2"><code className="flex-1 break-all rounded bg-zinc-50 p-2 font-mono text-xs">{WEBHOOK_URL}</code><Button type="button" variant="outline" size="sm" onClick={() => void copy(WEBHOOK_URL)} aria-label="Copy webhook URL"><Copy className="h-4 w-4" /></Button></div>
            <ol className="list-decimal space-y-1 pl-5 text-sm text-zinc-600">
              <li>In Meta for Developers, open your app → WhatsApp → Configuration.</li>
              <li>Paste the URL above as the Callback URL and the verify token as the Verify token, then Verify and save.</li>
              <li>Subscribe to the <span className="font-mono">messages</span> field so delivery and read receipts arrive.</li>
              <li>The URL must be publicly reachable over HTTPS.</li>
            </ol>
          </div>

          <div className="card space-y-3 p-5">
            <h2 className="font-display text-lg font-bold">Send a test</h2>
            <p className="text-xs text-zinc-500">Sends to the number you enter, ignoring customer consent. Use your own number only.</p>
            <Input label="Phone" value={testPhone} onChange={(e) => setTestPhone(e.target.value)} placeholder="9876543210" inputMode="tel" />
            <Select label="Template" value={testTpl} onChange={(e) => setTestTpl(e.target.value)}>{(templates.data ?? []).map((t) => <option key={t.id} value={t.name}>{t.name}</option>)}</Select>
            <Button loading={testing} disabled={testing || testPhone.trim().length < 8 || !testTpl} onClick={() => void sendTest()}>Send test message</Button>
            {testResult && <p role="status" className={`text-sm ${testResult.ok ? "text-green-700" : "text-error"}`}>{testResult.text}</p>}
          </div>
        </div>

        <div>
          <h2 className="mb-2 font-display text-lg font-bold">Message log <span className="text-sm font-normal text-zinc-500">(latest 100)</span></h2>
          <DataTable columns={cols} data={messages.data?.data ?? []} loading={messages.isLoading} error={messages.error ? (messages.error as Error).message : null} getRowId={(m) => m.id}
            emptyTitle="No messages yet" emptyText="Sent and failed WhatsApp messages appear here." />
        </div>
      </div>
    </RequireRole>
  );
}
