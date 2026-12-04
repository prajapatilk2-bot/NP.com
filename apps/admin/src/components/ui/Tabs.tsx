"use client";

import * as RTabs from "@radix-ui/react-tabs";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export const Tabs = RTabs.Root;
export const TabsList = ({ children, className }: { children: ReactNode; className?: string }) => <RTabs.List className={cn("mb-5 flex gap-1 overflow-x-auto border-b border-zinc-200", className)}>{children}</RTabs.List>;
export const TabsTrigger = ({ value, children }: { value: string; children: ReactNode }) => (
  <RTabs.Trigger value={value} className="-mb-px shrink-0 border-b-2 border-transparent px-4 py-2 text-sm font-semibold text-zinc-500 hover:text-secondary data-[state=active]:border-primary data-[state=active]:text-primary">{children}</RTabs.Trigger>
);
export const TabsContent = RTabs.Content;
