import { forwardRef, useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { cn } from "@/lib/cn";

const control = "w-full rounded-lg border bg-white px-3 text-sm text-secondary placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-primary/30 disabled:bg-zinc-50 disabled:text-zinc-400";

/** Label + control + error wrapper. Pass the control as children, or use the Input/Select/Textarea helpers below. */
export function FormField({ label, error, hint, htmlFor, children, className }: { label?: string; error?: string; hint?: string; htmlFor?: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn("w-full", className)}>
      {label && <label htmlFor={htmlFor} className="mb-1 block text-sm font-medium text-zinc-700">{label}</label>}
      {children}
      {error ? <p role="alert" className="mt-1 text-xs text-error">{error}</p> : hint ? <p className="mt-1 text-xs text-zinc-500">{hint}</p> : null}
    </div>
  );
}

interface Common { label?: string; error?: string; hint?: string }

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & Common>(({ label, error, hint, className, id, ...p }, ref) => {
  const auto = useId(); const iid = id ?? auto;
  return <FormField label={label} error={error} hint={hint} htmlFor={iid}><input ref={ref} id={iid} aria-invalid={error ? true : undefined} className={cn(control, "h-10", error ? "border-error" : "border-zinc-300", className)} {...p} /></FormField>;
});
Input.displayName = "Input";

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement> & Common>(({ label, error, hint, className, id, ...p }, ref) => {
  const auto = useId(); const iid = id ?? auto;
  return <FormField label={label} error={error} hint={hint} htmlFor={iid}><textarea ref={ref} id={iid} aria-invalid={error ? true : undefined} className={cn(control, "py-2", error ? "border-error" : "border-zinc-300", className)} {...p} /></FormField>;
});
Textarea.displayName = "Textarea";

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement> & Common>(({ label, error, hint, className, id, children, ...p }, ref) => {
  const auto = useId(); const iid = id ?? auto;
  return <FormField label={label} error={error} hint={hint} htmlFor={iid}><select ref={ref} id={iid} aria-invalid={error ? true : undefined} className={cn(control, "h-10", error ? "border-error" : "border-zinc-300", className)} {...p}>{children}</select></FormField>;
});
Select.displayName = "Select";
