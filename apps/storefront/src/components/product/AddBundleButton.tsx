"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { useCart } from "@/context/CartContext";

export function AddBundleButton({ bundleId, disabled }: { bundleId: string; disabled?: boolean }) {
  const { addBundle } = useCart();
  const [busy, setBusy] = useState(false);
  return (
    <Button size="lg" className="w-full sm:w-auto" disabled={disabled} loading={busy} onClick={async () => { setBusy(true); await addBundle(bundleId, 1); setBusy(false); }}>
      {disabled ? "Currently unavailable" : "Add bundle to cart"}
    </Button>
  );
}
