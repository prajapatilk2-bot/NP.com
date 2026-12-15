"use client";

import { useState } from "react";
import useSWR from "swr";
import { Gift, Calendar, Users, CheckCircle } from "lucide-react";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatCard } from "@/components/ui/StatCard";
import { Skeleton } from "@/components/ui/Skeleton";
import {
  getBirthdayConfig,
  getGiftOrders,
  getUpcomingBirthdays,
  skipGiftOrder,
  triggerBirthdayScan,
  updateBirthdayConfig,
} from "@/lib/api/birthday";
import { apiFetch } from "@/lib/api/client";

async function getShippingEnabled(): Promise<boolean> {
  const r = await apiFetch<{ value: string }>("/admin/settings/automation.shipping_enabled");
  return r.data?.value !== "false";
}
async function setShippingEnabled(val: boolean) {
  await apiFetch("/admin/settings", { method: "PATCH", body: JSON.stringify({ key: "automation.shipping_enabled", value: val ? "true" : "false" }) });
}

export default function BirthdayAutomationPage() {
  const { data: config, isLoading: configLoading, mutate: mutateConfig } = useSWR("birthday-config", getBirthdayConfig);
  const { data: upcoming, isLoading: upcomingLoading } = useSWR("birthday-upcoming", () => getUpcomingBirthdays(30));
  const { data: orders, isLoading: ordersLoading, mutate: mutateOrders } = useSWR("birthday-orders", () => getGiftOrders(1, 50));

  const [saving, setSaving] = useState(false);
  const [triggering, setTriggering] = useState(false);
  const [localTemplate, setLocalTemplate] = useState<string | null>(null);
  const { data: shippingEnabled, isLoading: shippingLoading, mutate: mutateShipping } = useSWR("shipping-enabled", getShippingEnabled);
  const [togglingShipping, setTogglingShipping] = useState(false);

  const template = localTemplate ?? config?.messageTemplate ?? "";

  async function toggleEnabled() {
    if (!config) return;
    setSaving(true);
    await updateBirthdayConfig({ enabled: !config.enabled }).catch(console.error);
    void mutateConfig();
    setSaving(false);
  }

  async function saveTemplate() {
    setSaving(true);
    await updateBirthdayConfig({ messageTemplate: template }).catch(console.error);
    setLocalTemplate(null);
    void mutateConfig();
    setSaving(false);
  }

  async function handleTriggerScan() {
    setTriggering(true);
    await triggerBirthdayScan().catch(console.error);
    setTriggering(false);
  }

  async function toggleShipping() {
    setTogglingShipping(true);
    await setShippingEnabled(!shippingEnabled).catch(console.error);
    void mutateShipping();
    setTogglingShipping(false);
  }

  async function handleSkip(id: string) {
    await skipGiftOrder(id).catch(console.error);
    void mutateOrders();
  }

  const confirmedCount = orders?.data.filter((o) => o.status === "CONFIRMED").length ?? 0;
  const pendingCount = orders?.data.filter((o) => o.status === "PENDING_CONFIRMATION").length ?? 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Birthday Automation"
        actions={
          <button
            onClick={handleTriggerScan}
            disabled={triggering}
            className="btn-secondary text-sm"
          >
            {triggering ? "Queuing scan…" : "Run Scan Now"}
          </button>
        }
      />

      {/* Stats */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {configLoading || ordersLoading ? Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-24 rounded-xl" />) : (
          <>
            <StatCard icon={Gift} label="Enabled" value={config?.enabled ? "Yes" : "No"} />
            <StatCard icon={Users} label="Upcoming (30d)" value={upcoming?.length ?? 0} />
            <StatCard icon={CheckCircle} label="Confirmed" value={confirmedCount} />
            <StatCard icon={Calendar} label="Pending" value={pendingCount} />
          </>
        )}
      </div>

      {/* Shipping Automation Toggle */}
      <div className="card p-4 flex items-center justify-between">
        <div>
          <p className="font-medium text-sm">Shipping Automation</p>
          <p className="text-xs text-zinc-500 mt-0.5">Auto-create shipments when orders are placed.</p>
        </div>
        {shippingLoading ? <Skeleton className="h-6 w-11 rounded-full" /> : (
          <button
            onClick={toggleShipping}
            disabled={togglingShipping}
            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
              shippingEnabled ? "bg-primary" : "bg-zinc-200"
            }`}
          >
            <span className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${shippingEnabled ? "translate-x-6" : "translate-x-1"}`} />
          </button>
        )}
      </div>

      {/* Config Card */}
      <div className="card p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-display font-bold text-secondary">Configuration</h2>
          {!configLoading && (
            <button
              onClick={toggleEnabled}
              disabled={saving}
              className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                config?.enabled ? "bg-primary" : "bg-zinc-200"
              }`}
            >
              <span className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${config?.enabled ? "translate-x-6" : "translate-x-1"}`} />
            </button>
          )}
        </div>

        {configLoading ? <Skeleton className="h-20" /> : (
          <div className="grid grid-cols-3 gap-4 text-sm">
            <div>
              <label className="text-xs font-medium text-zinc-500">Days Before Birthday</label>
              <p className="font-semibold">{config?.daysBeforeBirthday ?? 7}</p>
            </div>
            <div>
              <label className="text-xs font-medium text-zinc-500">Reminder After (hours)</label>
              <p className="font-semibold">{config?.reminderHours ?? 48}</p>
            </div>
            <div>
              <label className="text-xs font-medium text-zinc-500">Auto-skip After (hours)</label>
              <p className="font-semibold">{config?.skipAfterHours ?? 72}</p>
            </div>
          </div>
        )}

        <div>
          <label className="text-xs font-medium text-zinc-500 block mb-1">
            Message Template{" "}
            <span className="text-zinc-400">(use {"{{name}}"}, {"{{days}}"}, {"{{link}}"})</span>
          </label>
          <textarea
            className="w-full rounded-lg border px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-primary"
            rows={3}
            value={template}
            onChange={(e) => setLocalTemplate(e.target.value)}
          />
          {localTemplate !== null && localTemplate !== config?.messageTemplate && (
            <button onClick={saveTemplate} disabled={saving} className="mt-2 btn-primary text-sm">
              {saving ? "Saving…" : "Save Template"}
            </button>
          )}
        </div>
      </div>

      {/* Upcoming Birthdays */}
      <div className="card overflow-hidden">
        <div className="p-4 border-b">
          <h2 className="font-display font-bold text-secondary">Upcoming Birthdays (30 days)</h2>
        </div>
        {upcomingLoading ? (
          <div className="p-4 space-y-3">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-8" />)}</div>
        ) : !upcoming?.length ? (
          <p className="p-6 text-center text-sm text-zinc-500">No upcoming birthdays.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-zinc-50">
              <tr>
                {["Customer", "Phone", "Birthday"].map((h) => (
                  <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-zinc-500 uppercase tracking-wide">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {upcoming.map((c) => (
                <tr key={c.id} className="border-t hover:bg-zinc-50">
                  <td className="px-4 py-3 font-medium">{c.firstName} {c.lastName ?? ""}</td>
                  <td className="px-4 py-3 text-zinc-500">{c.phone ?? "—"}</td>
                  <td className="px-4 py-3">{new Date(c.nextBirthday).toLocaleDateString("en-IN", { month: "long", day: "numeric" })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Gift Orders */}
      <div className="card overflow-hidden">
        <div className="p-4 border-b">
          <h2 className="font-display font-bold text-secondary">Gift Orders</h2>
        </div>
        {ordersLoading ? (
          <div className="p-4 space-y-3">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-8" />)}</div>
        ) : !orders?.data.length ? (
          <p className="p-6 text-center text-sm text-zinc-500">No gift orders yet.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-zinc-50">
              <tr>
                {["Customer", "Year", "Status", "Created", ""].map((h) => (
                  <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-zinc-500 uppercase tracking-wide">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {orders.data.map((o) => (
                <tr key={o.id} className="border-t hover:bg-zinc-50">
                  <td className="px-4 py-3 font-medium">{o.customer.firstName} {o.customer.lastName ?? ""}</td>
                  <td className="px-4 py-3">{o.birthdayYear}</td>
                  <td className="px-4 py-3">
                    <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${
                      o.status === "CONFIRMED" ? "bg-green-100 text-green-700" :
                      o.status === "PENDING_CONFIRMATION" ? "bg-yellow-100 text-yellow-700" :
                      "bg-zinc-100 text-zinc-500"
                    }`}>
                      {o.status.replace("_", " ")}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-zinc-500">{new Date(o.createdAt).toLocaleDateString()}</td>
                  <td className="px-4 py-3">
                    {o.status === "PENDING_CONFIRMATION" && (
                      <button onClick={() => handleSkip(o.id)} className="text-xs text-zinc-500 hover:text-red-500 hover:underline">Skip</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
