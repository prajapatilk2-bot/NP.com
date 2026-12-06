"use client";

import { ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Input } from "@/components/ui/FormField";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { totpConfirm, totpDisable, totpSetup } from "@/lib/api/auth";

/** /security/2fa — scan the QR code with an authenticator app, confirm with a code. Also disables 2FA (needs a valid code). */
export function TwoFactorSetupView() {
  const { admin, refresh } = useAuth();
  const toast = useToast();
  const [setup, setSetup] = useState<{ secret: string; qrCodeDataUrl: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [disableOpen, setDisableOpen] = useState(false);

  const start = async () => {
    setBusy(true); setError(null);
    const r = await totpSetup();
    setBusy(false);
    if (r.error) { setError(r.error.message); return; }
    setSetup(r.data);
  };
  const confirm = async () => {
    setBusy(true); setError(null);
    const r = await totpConfirm(code.trim());
    setBusy(false);
    if (r.error) { setError(r.error.status === 401 ? "Invalid verification code." : r.error.status === 429 ? "Too many attempts. Please try again later." : r.error.message); return; }
    setSetup(null); setCode("");
    toast.addToast("2FA enabled", "success");
    await refresh();
  };
  const disable = async () => {
    const r = await totpDisable(code.trim());
    if (r.error) { toast.addToast(r.error.status === 401 ? "Invalid verification code." : r.error.message, "error"); throw new Error(r.error.message); }
    setCode(""); toast.addToast("2FA disabled", "success");
    await refresh();
  };

  return (
    <>
      <PageHeader title="Two-factor authentication" subtitle="Protect your admin account with a time-based code" actions={<Link href="/security" className="text-sm text-primary underline">← Security</Link>} />
      <div className="max-w-xl rounded-2xl border border-zinc-200 bg-white p-6">
        {admin?.twoFaEnabled ? (
          <>
            <div className="flex items-center gap-3"><ShieldCheck className="h-7 w-7 text-success" aria-hidden /><p className="text-lg font-semibold text-secondary">2FA is enabled</p></div>
            <p className="mt-2 text-sm text-zinc-600">To disable or reset 2FA, enter a current code from your authenticator app. Disabling is recorded as a critical security event.</p>
            <div className="mt-4 flex items-end gap-3"><div className="w-48"><Input label="Verification code" inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} /></div>
              <Button variant="danger" disabled={!/^\d{6}$/.test(code)} onClick={() => setDisableOpen(true)}>Disable 2FA</Button></div>
          </>
        ) : !setup ? (
          <>
            <p className="text-sm text-zinc-600">Use an authenticator app (Google Authenticator, Authy, 1Password…). After setup you&apos;ll enter a 6-digit code every time you sign in.</p>
            {error && <p role="alert" className="mt-3 text-sm text-error">{error}</p>}
            <Button className="mt-4" loading={busy} onClick={start}>Start setup</Button>
          </>
        ) : (
          <>
            <ol className="list-decimal space-y-1 pl-5 text-sm text-zinc-700"><li>Scan this QR code with your authenticator app.</li><li>Enter the 6-digit code it shows to confirm.</li></ol>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={setup.qrCodeDataUrl} alt="2FA QR code" width={200} height={200} className="mx-auto my-4 rounded-lg border border-zinc-200" />
            <p className="text-center text-xs text-zinc-500">Can&apos;t scan? Enter this key manually: <code className="select-all rounded bg-zinc-100 px-1.5 py-0.5 font-mono">{setup.secret}</code></p>
            <div className="mt-4 flex items-end gap-3"><div className="w-48"><Input label="Verification code" inputMode="numeric" maxLength={6} autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} error={error ?? undefined} /></div>
              <Button loading={busy} disabled={!/^\d{6}$/.test(code)} onClick={confirm}>Confirm &amp; enable</Button></div>
          </>
        )}
        {busy && !setup && !admin?.twoFaEnabled && <Skeleton className="mt-4 h-4 w-40" />}
      </div>
      <ConfirmDialog open={disableOpen} onOpenChange={setDisableOpen} destructive title="Disable two-factor authentication?" confirmLabel="Disable 2FA" description="Your account will be protected by your password only. This is logged as a critical security event." onConfirm={disable} />
    </>
  );
}
