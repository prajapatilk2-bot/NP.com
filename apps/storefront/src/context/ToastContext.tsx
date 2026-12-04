"use client";

import * as ToastPrimitive from "@radix-ui/react-toast";
import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";

export type ToastType = "success" | "error" | "info";
interface ToastItem { id: number; message: string; type: ToastType }
interface ToastContextValue { addToast: (message: string, type?: ToastType) => void }

const ToastContext = createContext<ToastContextValue>({ addToast: () => undefined });
export const useToast = () => useContext(ToastContext);

const ICONS = { success: CheckCircle2, error: AlertCircle, info: Info } as const;
const STYLES: Record<ToastType, string> = {
  success: "border-success/40 text-success",
  error: "border-error/40 text-error",
  info: "border-zinc-200 text-secondary",
};

let counter = 0;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const addToast = useCallback((message: string, type: ToastType = "info") => {
    setToasts((t) => [...t.slice(-3), { id: ++counter, message, type }]);
  }, []);
  const value = useMemo(() => ({ addToast }), [addToast]);

  return (
    <ToastContext.Provider value={value}>
      <ToastPrimitive.Provider swipeDirection="right" duration={4500}>
        {children}
        {toasts.map((t) => {
          const Icon = ICONS[t.type];
          return (
            <ToastPrimitive.Root
              key={t.id}
              onOpenChange={(open) => !open && setToasts((all) => all.filter((x) => x.id !== t.id))}
              className={cn("flex items-start gap-3 rounded-xl border bg-white p-4 shadow-lg data-[state=closed]:animate-out data-[state=closed]:fade-out data-[state=open]:animate-in data-[state=open]:slide-in-from-bottom-4", STYLES[t.type])}
            >
              <Icon className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
              <ToastPrimitive.Description className="flex-1 text-sm font-medium text-zinc-800">{t.message}</ToastPrimitive.Description>
              <ToastPrimitive.Close aria-label="Dismiss" className="text-zinc-400 hover:text-zinc-700">
                <X className="h-4 w-4" />
              </ToastPrimitive.Close>
            </ToastPrimitive.Root>
          );
        })}
        <ToastPrimitive.Viewport className="fixed inset-x-0 bottom-0 z-[100] m-0 flex max-h-screen w-full list-none flex-col gap-2 p-4 outline-none sm:inset-x-auto sm:right-0 sm:max-w-sm" />
      </ToastPrimitive.Provider>
    </ToastContext.Provider>
  );
}
