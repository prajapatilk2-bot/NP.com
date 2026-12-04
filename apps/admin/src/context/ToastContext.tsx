"use client";

import * as Toast from "@radix-ui/react-toast";
import { CheckCircle2, Info, X, XCircle } from "lucide-react";
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";

export type ToastType = "success" | "error" | "info";
interface Item { id: number; message: string; type: ToastType }
const Ctx = createContext<{ addToast: (message: string, type?: ToastType) => void } | null>(null);

export function useToast() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useToast must be used inside <ToastProvider>");
  return c;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Item[]>([]);
  const addToast = useCallback((message: string, type: ToastType = "info") => setItems((l) => [...l, { id: Date.now() + Math.random(), message, type }]), []);
  const value = useMemo(() => ({ addToast }), [addToast]);
  const Icon = { success: CheckCircle2, error: XCircle, info: Info };
  return (
    <Ctx.Provider value={value}>
      <Toast.Provider swipeDirection="right" duration={4500}>
        {children}
        {items.map((t) => {
          const I = Icon[t.type];
          return (
            <Toast.Root key={t.id} onOpenChange={(o) => !o && setItems((l) => l.filter((x) => x.id !== t.id))} className={cn("flex items-start gap-3 rounded-xl border bg-white p-4 shadow-lg", t.type === "error" ? "border-error/40" : t.type === "success" ? "border-success/40" : "border-zinc-200")}>
              <I className={cn("mt-0.5 h-5 w-5 shrink-0", t.type === "error" ? "text-error" : t.type === "success" ? "text-success" : "text-zinc-500")} aria-hidden />
              <Toast.Description className="flex-1 text-sm text-secondary">{t.message}</Toast.Description>
              <Toast.Close aria-label="Dismiss" className="text-zinc-400 hover:text-zinc-700"><X className="h-4 w-4" /></Toast.Close>
            </Toast.Root>
          );
        })}
        <Toast.Viewport className="fixed bottom-4 right-4 z-[100] flex w-96 max-w-[calc(100vw-2rem)] flex-col gap-2 outline-none" />
      </Toast.Provider>
    </Ctx.Provider>
  );
}
