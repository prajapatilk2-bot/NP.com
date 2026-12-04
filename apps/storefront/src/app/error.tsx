"use client";

import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/Button";

export default function Error({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="flex flex-col items-center px-4 py-20 text-center">
      <AlertTriangle className="mb-4 h-12 w-12 text-warning" aria-hidden />
      <h1 className="font-display text-2xl font-bold text-secondary">Something went wrong</h1>
      <p className="mt-2 text-zinc-500">We couldn&apos;t load this page. Please try again.</p>
      <Button className="mt-6" onClick={reset}>Try again</Button>
    </div>
  );
}
