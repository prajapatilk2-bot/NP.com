import { forwardRef, useId, type InputHTMLAttributes } from "react";
import { cn } from "@/lib/cn";

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  helperText?: string;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(({ label, error, helperText, className, id, ...props }, ref) => {
  const autoId = useId();
  const inputId = id ?? autoId;
  const describedBy = error ? `${inputId}-error` : helperText ? `${inputId}-help` : undefined;
  return (
    <div className="w-full">
      {label && <label htmlFor={inputId} className="mb-1.5 block text-sm font-medium text-zinc-700">{label}</label>}
      <input
        ref={ref}
        id={inputId}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={cn(
          "h-11 w-full rounded-xl border bg-white px-3.5 text-sm text-secondary placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-primary/40 disabled:bg-zinc-50 disabled:text-zinc-400",
          error ? "border-error" : "border-zinc-300 focus:border-primary",
          className,
        )}
        {...props}
      />
      {error ? <p id={`${inputId}-error`} role="alert" className="mt-1 text-xs text-error">{error}</p> : helperText ? <p id={`${inputId}-help`} className="mt-1 text-xs text-zinc-500">{helperText}</p> : null}
    </div>
  );
});
Input.displayName = "Input";
