"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { useAuth } from "@/context/AuthContext";
import { forgotPassword, resetPassword } from "@/lib/api/password";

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
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<z.infer<typeof loginSchema>>({ resolver: zodResolver(loginSchema) });
  const onSubmit = async (v: z.infer<typeof loginSchema>) => {
    setError(null);
    const r = await login(v.email, v.password);
    if (r.error) setError(r.error.status === 401 ? "Incorrect email or password." : r.error.message);
    else router.replace(next);
  };
  return (
    <Shell title="Welcome back" subtitle="Sign in to your NutroPact account.">
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        <Input label="Email" type="email" autoComplete="email" error={errors.email?.message} disabled={isSubmitting} {...register("email")} />
        <Input label="Password" type="password" autoComplete="current-password" error={errors.password?.message} disabled={isSubmitting} {...register("password")} />
        {error && <p role="alert" className="text-sm text-error">{error}</p>}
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
});

export function RegisterForm() {
  const { register: signUp } = useAuth();
  const router = useRouter();
  const next = safeNext(useSearchParams().get("next"));
  const [error, setError] = useState<string | null>(null);
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<z.infer<typeof registerSchema>>({ resolver: zodResolver(registerSchema), defaultValues: { marketingConsent: false } });
  const onSubmit = async (v: z.infer<typeof registerSchema>) => {
    setError(null);
    const r = await signUp(v);
    if (r.error) setError(r.error.status === 409 ? "An account with this email already exists. Try signing in." : r.error.message);
    else router.replace(next);
  };
  return (
    <Shell title="Create your account" subtitle="Faster checkout and order tracking.">
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        <Input label="Full name" autoComplete="name" error={errors.name?.message} disabled={isSubmitting} {...register("name")} />
        <Input label="Email" type="email" autoComplete="email" error={errors.email?.message} disabled={isSubmitting} {...register("email")} />
        <Input label="Mobile number" type="tel" inputMode="numeric" autoComplete="tel-national" maxLength={10} error={errors.phone?.message} disabled={isSubmitting} {...register("phone")} />
        <Input label="Password" type="password" autoComplete="new-password" helperText="8+ characters with uppercase, lowercase, number and special character" error={errors.password?.message} disabled={isSubmitting} {...register("password")} />
        <label className="flex items-start gap-2 text-sm text-zinc-600"><input type="checkbox" className="mt-1 h-4 w-4 accent-primary" disabled={isSubmitting} {...register("marketingConsent")} /> Send me offers and updates (optional)</label>
        {error && <p role="alert" className="text-sm text-error">{error}</p>}
        <Button type="submit" size="lg" className="w-full" loading={isSubmitting} disabled={isSubmitting}>Create account</Button>
      </form>
      <p className="mt-5 text-sm">Already have an account? <Link href="/account/login" className="text-primary hover:underline">Sign in</Link></p>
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
