"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { useAuth } from "@/context/AuthContext";
import { forgotPassword, resetPassword } from "@/lib/api/password";
import { resendVerification, verifyEmail, verifyPhone } from "@/lib/api/signup";
import type { PendingRegistration, SignupConfig } from "@/types/api";
import { cleanAnswers, CustomSignupFields, missingRequired, type Answers } from "./CustomSignupFields";

/** Only same-site relative redirects are honoured (prevents open redirects via ?next=). */
const safeNext = (n: string | null) => (n && n.startsWith("/") && !n.startsWith("//") && !/[\\\u0000-\u001f]/.test(n) ? n : "/account/dashboard");

const Shell = ({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) => (
  <div className="mx-auto max-w-md px-4 py-12 sm:px-6">
    <h1 className="font-display text-3xl font-extrabold text-secondary">{title}</h1>
    {subtitle && <p className="mt-2 text-zinc-600">{subtitle}</p>}
    <div className="mt-6">{children}</div>
  </div>
);

const loginSchema = z.object({ email: z.string().trim().email("Enter a valid email"), password: z.string().min(1, "Enter your password") });

export function LoginForm() {
  const { login } = useAuth();
  const router = useRouter();
  const next = safeNext(useSearchParams().get("next"));
  const [error, setError] = useState<string | null>(null);
  const [unverified, setUnverified] = useState<{ code: string; email: string } | null>(null);
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<z.infer<typeof loginSchema>>({ resolver: zodResolver(loginSchema) });
  const onSubmit = async (v: z.infer<typeof loginSchema>) => {
    setError(null);
    const r = await login(v.email, v.password);
    if (r.error) {
      setUnverified(r.error.code === "EMAIL_NOT_VERIFIED" || r.error.code === "PHONE_NOT_VERIFIED" ? { code: r.error.code, email: v.email } : null);
      setError(r.error.status === 401 ? "Incorrect email or password." : r.error.message);
    } else router.replace(next);
  };
  return (
    <Shell title="Welcome back" subtitle="Sign in to your NutroPact account.">
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        <Input label="Email" type="email" autoComplete="email" error={errors.email?.message} disabled={isSubmitting} {...register("email")} />
        <Input label="Password" type="password" autoComplete="current-password" error={errors.password?.message} disabled={isSubmitting} {...register("password")} />
        {error && <p role="alert" className="text-sm text-error">{error}</p>}
        {unverified?.code === "EMAIL_NOT_VERIFIED" && <ResendLink email={unverified.email} channel="email" label="Resend the verification email" />}
        {unverified?.code === "PHONE_NOT_VERIFIED" && <p className="text-sm"><Link href={`/account/verify-phone?email=${encodeURIComponent(unverified.email)}`} className="text-primary hover:underline">Enter your phone verification code</Link></p>}
        <Button type="submit" size="lg" className="w-full" loading={isSubmitting} disabled={isSubmitting}>Sign in</Button>
      </form>
      <div className="mt-5 flex justify-between text-sm"><Link href="/account/forgot-password" className="text-primary hover:underline">Forgot password?</Link><Link href={`/account/register${next !== "/account/dashboard" ? `?next=${encodeURIComponent(next)}` : ""}`} className="text-primary hover:underline">Create account</Link></div>
    </Shell>
  );
}

const registerSchema = z.object({
  name: z.string().trim().min(2, "Enter your full name"),
  email: z.string().trim().email("Enter a valid email"),
  phone: z.string().trim().regex(/^[6-9]\d{9}$/, "Enter a valid 10-digit mobile number"),
  password: z.string().min(8, "Password must be at least 8 characters and contain uppercase, lowercase, number, and special character.").max(128).regex(/[a-z]/, "Include a lowercase letter").regex(/[A-Z]/, "Include an uppercase letter").regex(/\d/, "Include a number").regex(/[^A-Za-z0-9]/, "Include a special character"),
  marketingConsent: z.boolean(),
  whatsappConsent: z.boolean(),
});

export function RegisterForm({ config }: { config?: SignupConfig | null }) {
  const { register: signUp } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  // A friend's invite link (?ref=CODE): remember it for the whole visit so it survives browsing before signing up.
  const [refCode, setRefCode] = useState<string | null>(null);
  useEffect(() => { const r = params.get("ref")?.trim(); if (r && /^[A-Za-z0-9]{4,20}$/.test(r)) sessionStorage.setItem("np_ref", r); setRefCode(sessionStorage.getItem("np_ref")); }, [params]);
  const [error, setError] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Answers>({});
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState<PendingRegistration | null>(null);
  const sections = config?.schema ?? [];
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<z.infer<typeof registerSchema>>({ resolver: zodResolver(registerSchema), defaultValues: { marketingConsent: false, whatsappConsent: false } });
  const onSubmit = async (v: z.infer<typeof registerSchema>) => {
    setError(null);
    const missing = missingRequired(sections, answers);
    setFieldErrors(missing);
    if (Object.keys(missing).length) return;
    const r = await signUp({ ...v, ...(sections.length ? { customFields: cleanAnswers(answers) } : {}), ...(refCode ? { referralCode: refCode } : {}) });
    if (r.error) {
      setError(r.error.status === 409 ? "An account with this email already exists. Try signing in." : r.error.message);
    } else if ("status" in r.data) {
      if (r.data.status === "PENDING_PHONE_VERIFICATION") router.replace(`/account/verify-phone?email=${encodeURIComponent(r.data.email)}`);
      else setPending(r.data);
    } else router.replace(next);
  };
  if (pending) {
    return (
      <Shell title="Check your inbox" subtitle={`We sent a verification link to ${pending.email}.`}>
        <p className="text-sm text-zinc-600">Click the link in the email to verify your address{pending.phoneVerificationRequired ? ", then you'll be asked for a code we send to your phone" : ""}. You can log in once you're verified.</p>
        <div className="mt-4"><ResendLink email={pending.email} channel="email" label="Didn't get it? Resend the email" /></div>
        <p className="mt-5 text-sm"><Link href="/account/login" className="text-primary hover:underline">Back to sign in</Link></p>
      </Shell>
    );
  }
  return (
    <Shell title="Create your account" subtitle="Faster checkout and order tracking.">
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        <Input label="Full name" autoComplete="name" error={errors.name?.message} disabled={isSubmitting} {...register("name")} />
        <Input label="Email" type="email" autoComplete="email" error={errors.email?.message} disabled={isSubmitting} {...register("email")} />
        <Input label="Mobile number" type="tel" inputMode="numeric" autoComplete="tel-national" maxLength={10} error={errors.phone?.message} disabled={isSubmitting} {...register("phone")} />
        <Input label="Password" type="password" autoComplete="new-password" helperText="8+ characters with uppercase, lowercase, number and special character" error={errors.password?.message} disabled={isSubmitting} {...register("password")} />
        <CustomSignupFields sections={sections} answers={answers} errors={fieldErrors} disabled={isSubmitting} onChange={(id, val) => { setAnswers((a) => ({ ...a, [id]: val })); setFieldErrors((e) => { const { [id]: _drop, ...rest } = e; return rest; }); }} />
        {refCode && <p className="rounded-xl bg-success/10 p-3 text-sm text-success" data-testid="ref-note">You were invited with code <strong>{refCode}</strong>.</p>}
        <label className="flex items-start gap-2 text-sm text-zinc-600"><input type="checkbox" className="mt-1 h-4 w-4 accent-primary" disabled={isSubmitting} {...register("marketingConsent")} /> Send me offers and updates (optional)</label>
        <label className="flex items-start gap-2 text-sm text-zinc-600"><input type="checkbox" className="mt-1 h-4 w-4 accent-primary" disabled={isSubmitting} {...register("whatsappConsent")} /> Send me order updates and offers on WhatsApp (optional)</label>
        {error && <p role="alert" className="text-sm text-error">{error}</p>}
        <Button type="submit" size="lg" className="w-full" loading={isSubmitting} disabled={isSubmitting}>Create account</Button>
      </form>
      <p className="mt-5 text-sm">Already have an account? <Link href="/account/login" className="text-primary hover:underline">Sign in</Link></p>
    </Shell>
  );
}

function ResendLink({ email, channel, label }: { email: string; channel: "email" | "phone"; label: string }) {
  const [state, setState] = useState<"idle" | "busy" | "sent">("idle");
  if (state === "sent") return <p role="status" className="text-sm text-success">If that account is awaiting verification, a new message is on its way.</p>;
  return <button type="button" disabled={state === "busy"} onClick={async () => { setState("busy"); await resendVerification(email, channel); setState("sent"); }} className="text-sm text-primary hover:underline disabled:opacity-60">{label}</button>;
}

/** /account/verify-email?token=… — the link from the verification email. */
export function VerifyEmailForm() {
  const token = useSearchParams().get("token");
  const router = useRouter();
  const [state, setState] = useState<"working" | "done" | "error">(token ? "working" : "error");
  const [message, setMessage] = useState(token ? "" : "This verification link is missing or invalid.");
  const ran = useRef(false);
  useEffect(() => {
    if (!token || ran.current) return;
    ran.current = true; // the token is single-use: never run twice (React strict mode)
    void verifyEmail(token).then((r) => {
      if (r.error) { setState("error"); setMessage(r.error.message); }
      else if (r.data.status === "PENDING_PHONE_VERIFICATION") router.replace(`/account/verify-phone?email=${encodeURIComponent(r.data.email ?? "")}`);
      else setState("done");
    });
  }, [token, router]);
  return (
    <Shell title="Email verification">
      {state === "working" && <p role="status" className="text-zinc-600">Verifying your email…</p>}
      {state === "done" && <><p role="status" className="rounded-xl bg-success/10 p-4 text-sm text-success">Your email is verified. You can sign in now.</p><p className="mt-5"><Link href="/account/login" className="text-primary hover:underline">Go to sign in</Link></p></>}
      {state === "error" && <><p role="alert" className="text-sm text-error">{message}</p><p className="mt-5 text-sm">Need a new link? Try signing in and choose “Resend the verification email”. <Link href="/account/login" className="text-primary hover:underline">Sign in</Link></p></>}
    </Shell>
  );
}

/** /account/verify-phone?email=… — enter the 6-digit code. */
export function VerifyPhoneForm() {
  const email = useSearchParams().get("email") ?? "";
  const router = useRouter();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  if (!email) return <Shell title="Phone verification"><p className="text-zinc-600">This page needs the email you registered with. <Link href="/account/login" className="text-primary hover:underline">Sign in</Link> to continue.</p></Shell>;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(code)) { setError("Enter the 6-digit code."); return; }
    setBusy(true); setError(null);
    const r = await verifyPhone(email, code);
    setBusy(false);
    if (r.error) setError(r.error.message); else { setDone(true); setTimeout(() => router.replace("/account/login"), 1500); }
  };
  return (
    <Shell title="Verify your phone" subtitle={`Enter the 6-digit code we sent to the mobile number on your account (${email}).`}>
      {done ? <p role="status" className="rounded-xl bg-success/10 p-4 text-sm text-success">Phone verified. Redirecting to sign in…</p> : (
        <form onSubmit={submit} noValidate className="space-y-4">
          <Input label="Verification code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} disabled={busy} />
          {error && <p role="alert" className="text-sm text-error">{error}</p>}
          <Button type="submit" size="lg" className="w-full" loading={busy} disabled={busy}>Verify</Button>
          <ResendLink email={email} channel="phone" label="Resend the code" />
        </form>
      )}
    </Shell>
  );
}

const forgotSchema = z.object({ email: z.string().trim().email("Enter a valid email") });
export function ForgotPasswordForm() {
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<z.infer<typeof forgotSchema>>({ resolver: zodResolver(forgotSchema) });
  const onSubmit = async (v: z.infer<typeof forgotSchema>) => {
    setError(null);
    const r = await forgotPassword(v.email);
    if (r.error) setError(r.error.message); else setSent(true);
  };
  return (
    <Shell title="Forgot password" subtitle="We'll email you a reset link.">
      {sent ? <p role="status" className="rounded-xl bg-success/10 p-4 text-sm text-success">If an account exists for that email, a reset link is on its way.</p> : (
        <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
          <Input label="Email" type="email" autoComplete="email" error={errors.email?.message} disabled={isSubmitting} {...register("email")} />
          {error && <p role="alert" className="text-sm text-error">{error}</p>}
          <Button type="submit" size="lg" className="w-full" loading={isSubmitting} disabled={isSubmitting}>Send reset link</Button>
        </form>
      )}
      <p className="mt-5 text-sm"><Link href="/account/login" className="text-primary hover:underline">Back to sign in</Link></p>
    </Shell>
  );
}

const resetSchema = z.object({ newPassword: z.string().min(8, "Password must be at least 8 characters and contain uppercase, lowercase, number, and special character.").max(128).regex(/[a-z]/, "Include a lowercase letter").regex(/[A-Z]/, "Include an uppercase letter").regex(/\d/, "Include a number").regex(/[^A-Za-z0-9]/, "Include a special character"), confirm: z.string() }).refine((d) => d.newPassword === d.confirm, { path: ["confirm"], message: "Passwords don't match" });
export function ResetPasswordForm() {
  const token = useSearchParams().get("token");
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<z.infer<typeof resetSchema>>({ resolver: zodResolver(resetSchema) });
  if (!token) return <Shell title="Invalid link"><p className="text-zinc-600">This reset link is missing or invalid. <Link href="/account/forgot-password" className="text-primary hover:underline">Request a new one</Link>.</p></Shell>;
  const onSubmit = async (v: z.infer<typeof resetSchema>) => {
    setError(null);
    const r = await resetPassword(token, v.newPassword);
    if (r.error) setError(r.error.message); else { setDone(true); setTimeout(() => router.replace("/account/login"), 1500); }
  };
  return (
    <Shell title="Choose a new password">
      {done ? <p role="status" className="rounded-xl bg-success/10 p-4 text-sm text-success">Password updated. Redirecting to sign in…</p> : (
        <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
          <Input label="New password" type="password" autoComplete="new-password" error={errors.newPassword?.message} disabled={isSubmitting} {...register("newPassword")} />
          <Input label="Confirm password" type="password" autoComplete="new-password" error={errors.confirm?.message} disabled={isSubmitting} {...register("confirm")} />
          {error && <p role="alert" className="text-sm text-error">{error}</p>}
          <Button type="submit" size="lg" className="w-full" loading={isSubmitting} disabled={isSubmitting}>Update password</Button>
        </form>
      )}
    </Shell>
  );
}
