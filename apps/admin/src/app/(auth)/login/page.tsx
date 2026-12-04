"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/FormField";
import { useAuth } from "@/context/AuthContext";

const schema = z.object({ email: z.string().trim().email("Enter a valid email"), password: z.string().min(1, "Enter your password") });
type Values = z.infer<typeof schema>;

export default function LoginPage() {
  const { login } = useAuth();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<Values>({ resolver: zodResolver(schema) });

  const onSubmit = async (v: Values) => {
    setError(null);
    const r = await login(v.email, v.password);
    if (r.error) { setError(r.error.status === 401 ? "Incorrect email or password." : r.error.status === 429 ? "Too many attempts. Try again in a few minutes." : r.error.message); return; }
    const next = new URLSearchParams(window.location.search).get("next");
    router.replace(next && next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard");
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-secondary px-4">
      <div className="w-full max-w-sm rounded-2xl bg-white p-8 shadow-xl">
        <p className="font-display text-2xl font-extrabold text-secondary">Nutro<span className="text-primary">Pact</span> <span className="ml-1 rounded bg-primary/10 px-1.5 py-0.5 align-middle text-xs font-bold uppercase text-primary">Admin</span></p>
        <h1 className="mt-6 text-lg font-semibold text-secondary">Sign in</h1>
        <form onSubmit={handleSubmit(onSubmit)} noValidate className="mt-4 space-y-4">
          <Input label="Email" type="email" autoComplete="username" error={errors.email?.message} disabled={isSubmitting} {...register("email")} />
          <Input label="Password" type="password" autoComplete="current-password" error={errors.password?.message} disabled={isSubmitting} {...register("password")} />
          {error && <p role="alert" className="text-sm text-error">{error}</p>}
          <Button type="submit" className="w-full" loading={isSubmitting}>Sign in</Button>
        </form>
        <p className="mt-4 text-xs text-zinc-500">Admin accounts are created by a Super Admin.</p>
      </div>
    </div>
  );
}
