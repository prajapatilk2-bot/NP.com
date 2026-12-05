"use client";

import { CheckCircle2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";

type Values = { name: string; email: string; subject: string; message: string };
const EMPTY: Values = { name: "", email: "", subject: "", message: "" };

/** Client-side only for now. TODO: Connect to email service in future (POST the values to the API / an email provider). */
export function ContactForm() {
  const [v, setV] = useState<Values>(EMPTY);
  const [errors, setErrors] = useState<Partial<Record<keyof Values, string>>>({});
  const [sent, setSent] = useState(false);
  const set = (k: keyof Values) => (e: { target: { value: string } }) => setV((p) => ({ ...p, [k]: e.target.value }));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const next: typeof errors = {};
    if (!v.name.trim()) next.name = "Please enter your name";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email.trim())) next.email = "Enter a valid email address";
    if (!v.subject.trim()) next.subject = "Please enter a subject";
    if (v.message.trim().length < 10) next.message = "Message should be at least 10 characters";
    setErrors(next);
    if (Object.keys(next).length === 0) { setSent(true); setV(EMPTY); }
  };

  if (sent) {
    return (
      <div role="status" className="card flex flex-col items-center gap-3 p-8 text-center">
        <CheckCircle2 className="h-10 w-10 text-green-600" aria-hidden />
        <h2 className="font-display text-xl font-bold text-secondary">Thank you!</h2>
        <p className="text-sm text-zinc-600">We&apos;ve received your message and will get back to you soon.</p>
        <Button variant="outline" size="sm" onClick={() => setSent(false)}>Send another message</Button>
      </div>
    );
  }
  return (
    <form onSubmit={submit} noValidate className="card space-y-4 p-6" aria-label="Contact form">
      <Input label="Name" autoComplete="name" value={v.name} onChange={set("name")} error={errors.name} />
      <Input label="Email" type="email" autoComplete="email" value={v.email} onChange={set("email")} error={errors.email} />
      <Input label="Subject" value={v.subject} onChange={set("subject")} error={errors.subject} />
      <div>
        <label htmlFor="contact-message" className="mb-1.5 block text-sm font-medium text-zinc-700">Message</label>
        <textarea id="contact-message" rows={5} value={v.message} onChange={set("message")} aria-invalid={errors.message ? true : undefined}
          className={`w-full rounded-xl border bg-white px-3.5 py-2.5 text-sm text-secondary placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-primary/40 ${errors.message ? "border-error" : "border-zinc-300 focus:border-primary"}`} />
        {errors.message && <p role="alert" className="mt-1 text-xs text-error">{errors.message}</p>}
      </div>
      <Button type="submit" className="w-full sm:w-auto">Send message</Button>
    </form>
  );
}
