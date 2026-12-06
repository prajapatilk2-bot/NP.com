"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/FormField";
import { useAuth } from "@/context/AuthContext";

const schema = z.object({ email: z.string().trim().email("Enter a valid email"), password: z.string().min(1, "Enter your password") });
type Values = z.infer<typeof schema>;
const codeSchema = z.object({ code: z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code from your authenticator app") });

/** Only same-site relative paths (open-redirect protection). Mirrors the API's validateRedirectUrl. */
const safeNext = (n: string | null) => (n && n.startsWith("/") && !n.startsWith("//") && !/[\\\u0000-\u001f]/.test(n) ? n : "/dashboard");

export default function LoginPage() {
  const { login, verifyTotp } = useAuth();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [tempToken, setTempToken] = useState<string | null>(null);
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<Values>({ resolver: zodResolver(schema) });
  const code = useForm<z.infer<typeof codeSchema>>({ resolver: zodResolver(codeSchema) });

  useEffect(() => { if (new URLSearchParams(window.location.search).get("reason") === "inactive") setNotice("Session expired due to inactivity."); }, []);

  const done = (firstLogin: boolean | undefined, twoFaEnabled: boolean) => {
    const next = safeNext(new URLSearchParams(window.location.search).get("next"));
    // New admins without 2FA are sent straight to the 2FA setup page.
    router.replace(firstLogin && !twoFaEnabled ? "/security/2fa" : next);
  };

  const onSubmit = async (v: Values) => {
    setError(null); setNotice(null);
    const r = await login(v.email, v.password);
    if (r.error) { setError(r.error.status === 401 ? "Invalid credentials." : r.error.status === 429 ? "Too many requests. Please try again later." : r.error.message); return; }
    if ("requiresTotp" in r.data) { setTempToken(r.data.tempToken); return; }
    done(r.data.user.firstLogin, r.data.user.twoFaEnabled);
  };

  const onCode = async (v: z.infer<typeof codeSchema>) => {
    setError(null);
    if (!tempToken) return;
    const r = await verifyTotp(tempToken, v.code);
    if (r.error) {
      setError(r.error.status === 401 ? "Invalid verification code." : r.error.status === 429 ? "Too many attempts. Please try again later." : r.error.message);
      if (r.error.status === 401 && /expired/i.test(r.error.message)) setTempToken(null);
      return;
    }
    done(false, true);
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-secondary px-4">
      <div className="w-full max-w-sm rounded-2xl bg-white p-8 shadow-xl">
        <p className="font-display text-2xl font-extrabold text-secondary">Nutro<span className="text-primary">Pact</span> <span className="ml-1 rounded bg-primary/10 px-1.5 py-0.5 align-middle text-xs font-bold uppercase text-primary">Admin</span></p>
        {notice && <p role="status" className="mt-4 rounded-lg bg-warning/10 px-3 py-2 text-sm text-warning">{notice}</p>}
        {!tempToken ? (
          <>
            <h1 className="mt-6 text-lg font-semibold text-secondary">Sign in</h1>
            <form onSubmit={handleSubmit(onSubmit)} noValidate className="mt-4 space-y-4">
              <Input label="Email" type="email" autoComplete="username" error={errors.email?.message} disabled={isSubmitting} {...register("email")} />
              <Input label="Password" type="password" autoComplete="current-password" error={errors.password?.message} disabled={isSubmitting} {...register("password")} />
              {error && <p role="alert" className="text-sm text-error">{error}</p>}
              <Button type="submit" className="w-full" loading={isSubmitting}>Sign in</Button>
            </form>
            <p className="mt-4 text-xs text-zinc-500">Admin accounts are created by a Super Admin.</p>
          </>
        ) : (
          <>
            <h1 className="mt-6 text-lg font-semibold text-secondary">Two-factor verification</h1>
            <p className="mt-1 text-sm text-zinc-600">Enter the 6-digit code from your authenticator app.</p>
            <form onSubmit={code.handleSubmit(onCode)} noValidate className="mt-4 space-y-4">
              <Input label="Verification code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} autoFocus error={code.formState.errors.code?.message} disabled={code.formState.isSubmitting} {...code.register("code")} />
              {error && <p role="alert" className="text-sm text-error">{error}</p>}
              <Button type="submit" className="w-full" loading={code.formState.isSubmitting}>Verify</Button>
              <button type="button" className="w-full text-center text-sm text-zinc-500 hover:underline" onClick={() => { setTempToken(null); setError(null); }}>Back to sign in</button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
