"use client";

import { useState, type ReactNode } from "react";
import { Sidebar } from "@/components/layout/Sidebar";
import { Topbar } from "@/components/layout/Topbar";
import { Spinner } from "@/components/ui/Spinner";
import { useAuth } from "@/context/AuthContext";
import { useEffect } from "react";

export default function DashboardLayout({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const { admin, isLoading } = useAuth();
  useEffect(() => { if (!isLoading && !admin) window.location.assign("/login"); }, [isLoading, admin]);
  if (isLoading || !admin) return <div className="flex h-screen items-center justify-center"><Spinner className="h-8 w-8" /></div>;
  return (
    <div className="min-h-screen bg-zinc-50">
      <Sidebar open={open} onClose={() => setOpen(false)} />
      <div className="md:pl-16 xl:pl-60">
        <Topbar onMenu={() => setOpen(true)} />
        <main className="mx-auto max-w-[1400px] p-4 sm:p-6">{children}</main>
      </div>
    </div>
  );
}
