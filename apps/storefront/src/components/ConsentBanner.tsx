"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { CONSENT_EVENT, getConsent, setConsent } from "@/lib/consent";

/**
 * Cookie consent. A slim fixed bar at the bottom (never covers the page's main CTAs, never blocks scrolling); "Manage Preferences"
 * opens a modal. WhatsApp marketing is NOT offered here — it needs its own explicit opt-in (checkout / profile).
 */
export function ConsentBanner() {
  const [show, setShow] = useState(false);
  const [manage, setManage] = useState(false);
  const [analytics, setAnalytics] = useState(false);
  const [email, setEmail] = useState(false);

  useEffect(() => {
    const sync = () => setShow(getConsent().savedAt === 0);
    sync();
    window.addEventListener(CONSENT_EVENT, sync);
    return () => window.removeEventListener(CONSENT_EVENT, sync);
  }, []);

  if (!show) return null;
  const acceptAll = () => { setConsent({ analytics: true, marketingEmail: true }); setManage(false); };
  const save = () => { setConsent({ analytics, marketingEmail: email }); setManage(false); };
  const dismiss = () => setConsent({ analytics: false }); // closing without choosing = essential cookies only

  return (
    <>
      <div role="region" aria-label="Cookie preferences" className="fixed inset-x-0 bottom-0 z-50 border-t border-zinc-200 bg-white/95 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 shadow-[0_-4px_16px_rgba(0,0,0,0.08)] backdrop-blur">
        <div className="mx-auto flex max-w-5xl flex-col gap-3 sm:flex-row sm:items-center">
          <p className="flex-1 text-sm text-zinc-600">We use cookies to keep the store working and, with your permission, to understand how it&apos;s used and show relevant offers. You can change this any time.</p>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Button size="sm" onClick={acceptAll}>Accept All</Button>
            <Button size="sm" variant="outline" onClick={() => { const c = getConsent(); setAnalytics(c.analytics); setEmail(c.marketingEmail); setManage(true); }}>Manage Preferences</Button>
            <button type="button" onClick={dismiss} aria-label="Dismiss cookie banner" className="rounded-lg px-2 py-1 text-xs font-semibold text-zinc-500 hover:bg-zinc-100">Essential only</button>
          </div>
        </div>
      </div>
      <Dialog.Root open={manage} onOpenChange={setManage}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-[60] bg-black/50" />
          <Dialog.Content className="fixed left-1/2 top-1/2 z-[60] w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-2xl bg-white p-6 shadow-xl focus:outline-none">
            <Dialog.Title className="font-display text-xl font-bold text-secondary">Cookie preferences</Dialog.Title>
            <Dialog.Description className="mt-1 text-sm text-zinc-500">Essential cookies (cart, sign-in, checkout) are always on.</Dialog.Description>
            <div className="mt-4 space-y-3">
              <Toggle label="Analytics & Performance" hint="Helps us improve the store and measure our ads." checked={analytics} onChange={setAnalytics} />
              <Toggle label="Marketing Emails" hint="Offers and product news by email." checked={email} onChange={setEmail} />
            </div>
            <div className="mt-6 flex justify-end gap-2">
              <Dialog.Close asChild><Button variant="outline" size="sm">Cancel</Button></Dialog.Close>
              <Button size="sm" onClick={save}>Save preferences</Button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}

function Toggle({ label, hint, checked, onChange }: { label: string; hint: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-zinc-200 p-3">
      <input type="checkbox" className="mt-1 h-4 w-4 accent-primary" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span><span className="block text-sm font-semibold text-secondary">{label}</span><span className="block text-xs text-zinc-500">{hint}</span></span>
    </label>
  );
}
