"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import useSWR from "swr";
import { AddressForm } from "@/components/account/AddressForm";
import { CartSummary } from "@/components/cart/CartSummary";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { SafeImage } from "@/components/ui/SafeImage";
import { Skeleton } from "@/components/ui/Skeleton";
import { useAuth } from "@/context/AuthContext";
import { useCart } from "@/context/CartContext";
import { useToast } from "@/context/ToastContext";
import { TokenResult, usePayment } from "@/hooks/usePayment";
import { type CheckoutQuote, getQuote, inr, type MethodCode, ORDER_METHOD } from "@/lib/api/checkout";
import { cn } from "@/lib/cn";
import { useAdPixels } from "@/hooks/useAdPixels";
import { track } from "@/lib/analytics";
import { getConsent, setConsent } from "@/lib/consent";
import { getAddresses } from "@/lib/api/customers";
import { createOrder } from "@/lib/api/orders";
import { formatINR } from "@/lib/format";
import { ShoppingBag } from "lucide-react";
import type { Address, AddressInput, CreatedOrder } from "@/types/api";

type Step = 0 | 1 | 2;
const STEPS = ["Address", "Review", "Payment"];

export function CheckoutView() {
  const router = useRouter();
  const { user } = useAuth();
  const { cart, isLoading: cartLoading, refresh } = useCart();
  const { addToast } = useToast();
  const { pay, payToken, resumeToken, paying } = usePayment();
  const { data: saved, isLoading: addrLoading, mutate } = useSWR<Address[]>("addresses", async () => (await getAddresses()).data ?? []);
  const [step, setStep] = useState<Step>(0);
  const [addressId, setAddressId] = useState<string | null>(null);
  const [newAddress, setNewAddress] = useState<AddressInput | null>(null);
  const [adding, setAdding] = useState(false);
  const [placing, setPlacing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Once an order exists the cart is consumed server-side: retries must re-pay THIS order, never create another.
  const [order, setOrder] = useState<CreatedOrder | null>(null);
  const started = useRef(false);
  // Redirect gateways (PayU/CCAvenue) leave the site and bounce the customer back here: restore the checkout, and either pick up the
  // already-verified token (?tokenOrder=…&tokenPaid=1) or show the failure (?payment=failed).
  const RETURN_KEY = "np_checkout_return";
  const resumed = useRef(false);
  useEffect(() => {
    if (resumed.current) return; resumed.current = true;
    const q = new URLSearchParams(window.location.search);
    const tokenOrder = q.get("tokenOrder"), failed = q.get("payment") === "failed";
    if (!tokenOrder && !failed) return;
    try {
      const saved = JSON.parse(sessionStorage.getItem(RETURN_KEY) ?? "null") as { addressId: string | null; newAddress: AddressInput | null } | null;
      if (saved?.addressId) setAddressId(saved.addressId); else if (saved?.newAddress) { setNewAddress(saved.newAddress); setAdding(false); }
    } catch { /* nothing to restore */ }
    setMethod("PARTIAL_COD"); setStep(2);
    window.history.replaceState(null, "", window.location.pathname);
    if (tokenOrder) { sessionStorage.removeItem(RETURN_KEY); void resumeToken(tokenOrder).then((r) => { if (r.status === "paid") setToken(r); else setError(r.message); }); }
    else setError(q.get("token") ? "Your advance payment didn’t go through. No order was placed — please try again." : "Your payment didn’t go through. If money was deducted it will be refunded automatically. You can retry the payment from your orders.");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Payment options, their order, the primary (preselected) one and every amount come from the server quote (Payments & Delivery).
  const [method, setMethod] = useState<MethodCode | null>(null);
  const [speed, setSpeed] = useState<"STANDARD" | "EXPRESS">("STANDARD");
  // NutroPact Cash is a toggle on top of the chosen method, not a method of its own. Amounts always come from the server quote.
  const [useWallet, setUseWallet] = useState(false);
  const [pendingRef] = useState(() => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Date.now())));
  // A paid token is kept so a failed order submission can be retried WITHOUT charging the customer again.
  const [token, setToken] = useState<Extract<TokenResult, { status: "paid" }> | null>(null);
  const quoteKey = step >= 1 && cart?.id && (addressId || newAddress) ? ["quote", cart.id, cart.total, cart.itemCount, addressId, newAddress?.pincode, newAddress?.state, method, speed, useWallet] : null;
  const { data: quote, error: quoteError, mutate: requote, isValidating: quoting } = useSWR<CheckoutQuote>(quoteKey, async () => {
    const r = await getQuote({ cartId: cart!.id!, ...(addressId ? { shippingAddressId: addressId } : { shippingAddress: newAddress! }), ...(method ? { paymentMethod: ORDER_METHOD[method] } : {}), deliverySpeed: speed, ...(useWallet ? { useWallet: true } : {}) });
    if (r.error) throw new Error(r.error.message);
    return r.data;
  }, { keepPreviousData: true, revalidateOnFocus: false });
  const pixels = useAdPixels();

  useEffect(() => {
    if (cart && (cart.items.length > 0 || (cart.bundles?.length ?? 0) > 0) && !started.current) { started.current = true;
      const eventId = track("CHECKOUT_STARTED", { itemCount: cart.itemCount, total: cart.total, value: cart.total });
      pixels.initiateCheckout({ value: cart.total, itemCount: cart.itemCount, items: cart.items.map((i) => ({ id: i.productId, price: i.unitPrice, quantity: i.quantity })), eventId }); }
  }, [cart]);
  useEffect(() => { if (saved && !addressId && !newAddress) { const d = saved.find((a) => a.isDefault) ?? saved[0]; if (d) setAddressId(d.id); else setAdding(true); } }, [saved, addressId, newAddress]);

  const goto = (s: Step) => { setStep(s); setError(null); track("CHECKOUT_STEP", { step: STEPS[s] }); };
  const chosen = saved?.find((a) => a.id === addressId);
  // WhatsApp opt-in: separate from the cookie banner, optional, only offered when a phone number is on the order.
  const [waOptIn, setWaOptIn] = useState(false);
  useEffect(() => { setWaOptIn(getConsent().whatsappMarketing); }, []);
  const orderPhone = (chosen?.phone ?? newAddress?.phone ?? "").trim();
  const showWaOptIn = process.env.NEXT_PUBLIC_SHOW_WHATSAPP_OPTIN !== "false" && !!user && orderPhone.length > 0;
  const saveWaOptIn = () => { if (showWaOptIn && waOptIn !== getConsent().whatsappMarketing) setConsent({ whatsappMarketing: waOptIn }, "checkout"); };

  const payNow = async (o: CreatedOrder) => {
    const r = await pay({ orderId: o.orderId, orderNumber: o.orderNumber }, user);
    if (r.status === "paid") {
      // PURCHASE is tracked on the success page (it carries the campaign click for attribution).
      await refresh();
      router.replace(`/checkout/success/${r.orderNumber}`);
      return;
    }
    setError(r.message);
  };

  const addrBody = () => (addressId ? { shippingAddressId: addressId, billingAddressId: addressId } : { shippingAddress: newAddress!, billingAddress: newAddress! });
  // Default: the method the server priced (the primary one when eligible); a choice that became ineligible falls back to it.
  const quoted = quote?.methods ?? [];
  const wq = quote?.wallet ?? null;
  const walletOn = useWallet && !!wq?.usable;
  const coversAll = walletOn && !!wq?.coversAll;
  const quotedMethod = quote?.breakdown.method === "WALLET" ? null : (quote?.breakdown.method as MethodCode | undefined);
  const chosenMethod: MethodCode = (method && quoted.find((m) => m.code === method)?.eligible ? method : null) ?? quotedMethod ?? quoted.find((m) => m.eligible)?.code ?? "ONLINE";
  const chosenQuote = quoted.find((m) => m.code === chosenMethod);
  useEffect(() => { if (method && quote && !quoted.find((m) => m.code === method)?.eligible) setMethod(null); }, [quote]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (quote && speed === "EXPRESS" && !quote.delivery.expressAvailable) setSpeed("STANDARD"); }, [quote, speed]);
  /** The server re-prices at order time; if it disagrees (method no longer allowed, advance changed) refresh the figures. */
  const priceChanged = (code?: string) => code === "PAYMENT_METHOD_UNAVAILABLE" || code === "TOKEN_MISMATCH" || code === "WALLET_BALANCE_CHANGED" || code === "WALLET_INSUFFICIENT" || code === "WALLET_UNAVAILABLE";

  /** COD and partial COD: the order is created in one call; there is no further payment step on our side. */
  const placeCod = async (m: "COD" | "PARTIAL_COD") => {
    if (!cart?.id) { setError("Your cart could not be found."); return; }
    let t = token;
    if (m === "PARTIAL_COD" && !t) {
      if (!chosenQuote?.payNowPaise) { setError("Please wait for the amounts to load."); return; }
      const a = chosen ?? newAddress;
      const r = await payToken({ pendingRef, amount: chosenQuote.payNowPaise / 100, cartId: cart.id, contact: { name: a ? `${a.firstName} ${a.lastName}`.trim() : undefined, email: user?.email, phone: orderPhone || undefined },
        address: addressId ? { shippingAddressId: addressId } : { shippingAddress: newAddress! }, deliverySpeed: speed, useWallet: walletOn,
        beforeRedirect: () => sessionStorage.setItem(RETURN_KEY, JSON.stringify({ addressId, newAddress })) }, user);
      if (r.status !== "paid") { setError(r.message); if (r.status === "error") void requote(); return; }
      t = r; setToken(r);
    }
    const r = await createOrder({ cartId: cart.id, ...addrBody(), paymentMethod: m, deliverySpeed: speed, ...(walletOn ? { useWallet: true } : {}), ...(m === "PARTIAL_COD" && t ? { tokenAmount: t.tokenAmount, tokenOrderId: t.tokenOrderId, ...(t.tokenPaymentId ? { tokenPaymentId: t.tokenPaymentId } : {}), ...(t.tokenSignature ? { tokenSignature: t.tokenSignature } : {}) } : {}) });
    if (r.error) { if (priceChanged(r.error.code)) void requote(); setError(m === "PARTIAL_COD" ? `${r.error.message} Your payment is safe — press the button again to retry, or contact support.` : r.error.message); return; }
    await refresh();
    router.replace(`/checkout/success/${r.data.orderNumber}`);
  };

  const place = async () => {
    if (placing || paying) return;
    saveWaOptIn();
    setError(null);
    setPlacing(true);
    try {
      if (!order && coversAll) {
        if (!cart?.id) { setError("Your cart could not be found."); return; }
        const r = await createOrder({ cartId: cart.id, ...addrBody(), paymentMethod: "WALLET", useWallet: true, deliverySpeed: speed });
        if (r.error) { if (priceChanged(r.error.code)) void requote(); setError(r.error.message); return; }
        await refresh(); router.replace(`/checkout/success/${r.data.orderNumber}`); return;
      }
      if (!order && (token || chosenMethod !== "ONLINE")) { await placeCod(token ? "PARTIAL_COD" : chosenMethod === "COD" ? "COD" : "PARTIAL_COD"); return; }
      if (order) { await payNow(order); return; }
      if (!cart?.id) { setError("Your cart could not be found."); return; }
      const r = await createOrder({ cartId: cart.id, ...addrBody(), paymentMethod: "PREPAID", deliverySpeed: speed, ...(walletOn ? { useWallet: true } : {}) });
      if (r.error) { if (priceChanged(r.error.code)) void requote(); setError(r.error.message); return; }
      setOrder(r.data);
      await payNow(r.data);
    } finally {
      setPlacing(false);
    }
  };

  if (cartLoading || addrLoading) return <div className="mx-auto max-w-5xl space-y-4 px-4 py-10"><Skeleton className="h-10 w-1/3" /><Skeleton className="h-64 w-full rounded-2xl" /></div>;
  if (!order && (!cart || (cart.items.length === 0 && !(cart.bundles?.length)))) return <EmptyState icon={ShoppingBag} heading="Your cart is empty" cta={{ label: "Continue shopping", href: "/products" }} />;

  const busy = placing || paying;
  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <h1 className="font-display text-3xl font-extrabold text-secondary">Checkout</h1>
      <ol className="my-6 flex items-center gap-2 text-sm font-semibold" aria-label="Checkout steps">
        {STEPS.map((s, i) => <li key={s} className={cn("flex items-center gap-2", i <= step ? "text-primary" : "text-zinc-400")}><span className={cn("flex h-7 w-7 items-center justify-center rounded-full border-2 text-xs", i <= step ? "border-primary" : "border-zinc-300")}>{i + 1}</span>{s}{i < 2 && <span className="mx-1 h-px w-6 bg-zinc-300" />}</li>)}
      </ol>
      <div className="grid gap-8 lg:grid-cols-[1fr_20rem]">
        <section className="min-w-0 space-y-5">
          {step === 0 && (
            <>
              <h2 className="font-display text-xl font-bold">Delivery address</h2>
              {(saved ?? []).length > 0 && (
                <ul className="space-y-3">{saved!.map((a) => (
                  <li key={a.id}><label className={cn("card flex cursor-pointer items-start gap-3 p-4 text-sm", addressId === a.id && "border-primary ring-1 ring-primary")}>
                    <input type="radio" name="addr" className="mt-1 accent-primary" checked={addressId === a.id} onChange={() => { setAddressId(a.id); setNewAddress(null); setAdding(false); }} />
                    <span><span className="font-semibold">{a.firstName} {a.lastName}</span><br />{a.addressLine1}{a.addressLine2 ? `, ${a.addressLine2}` : ""}, {a.city}, {a.state} {a.pincode}<br />{a.phone}</span>
                  </label></li>
                ))}</ul>
              )}
              {adding ? (
                <div className="card p-5"><AddressForm submitLabel="Use this address" onCancel={(saved ?? []).length ? () => setAdding(false) : undefined} onSubmit={async (v) => {
                  // Saving to the address book is best-effort; checkout proceeds either way.
                  const { createAddress } = await import("@/lib/api/customers");
                  const r = await createAddress(v);
                  if (r.data) { await mutate(); setAddressId(r.data.id); setNewAddress(null); } else { setAddressId(null); setNewAddress(v); }
                  setAdding(false);
                }} /></div>
              ) : <Button variant="outline" size="sm" onClick={() => setAdding(true)}>+ Add new address</Button>}
              <Button size="lg" disabled={adding || (!addressId && !newAddress)} onClick={() => goto(1)}>Continue to review</Button>
            </>
          )}
          {step === 1 && cart && (
            <>
              <h2 className="font-display text-xl font-bold">Review your order</h2>
              <ul className="card divide-y divide-zinc-100 p-4">{cart.items.map((i) => (
                <li key={i.id} className="flex items-center gap-3 py-3 text-sm"><div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-zinc-50"><SafeImage src={i.image?.url} alt={i.productName} fill sizes="56px" className="object-cover" /></div><div className="flex-1"><p className="font-semibold text-secondary">{i.productName}</p><p className="text-zinc-500">{i.variantName} × {i.quantity}</p></div><p className="font-bold">{formatINR(i.lineTotal)}</p></li>
              ))}{(cart.bundles ?? []).map((b) => (
                <li key={b.id} className="flex items-center gap-3 py-3 text-sm"><div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-zinc-50"><SafeImage src={b.image ?? undefined} alt={b.name} fill sizes="56px" className="object-cover" /></div><div className="flex-1"><p className="font-semibold text-secondary">{b.name}</p><p className="text-zinc-500">Bundle × {b.quantity}</p></div><p className="font-bold">{formatINR(b.priceTotal)}</p></li>
              ))}</ul>
              <p className="text-sm text-zinc-600">Delivering to: {chosen ? `${chosen.addressLine1}, ${chosen.city} ${chosen.pincode}` : newAddress ? `${newAddress.addressLine1}, ${newAddress.city} ${newAddress.pincode}` : ""}</p>
              {showWaOptIn && (
                <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-zinc-200 p-3 text-sm">
                  <input type="checkbox" className="mt-0.5 h-4 w-4 accent-primary" checked={waOptIn} onChange={(e) => setWaOptIn(e.target.checked)} />
                  <span className="text-zinc-700">Send me order updates and offers on WhatsApp <span className="block text-xs text-zinc-500">Optional. Sent to {orderPhone}. You can opt out any time.</span></span>
                </label>
              )}
              {cart.hasUnavailableItems && <p role="alert" className="text-sm text-error">Some items are unavailable. <Link href="/cart" className="underline">Update your cart</Link>.</p>}
              <div className="flex gap-3"><Button variant="outline" onClick={() => goto(0)}>Back</Button><Button size="lg" disabled={cart.hasUnavailableItems} onClick={() => goto(2)}>Continue to payment</Button></div>
            </>
          )}
          {step === 2 && (
            <>
              <h2 className="font-display text-xl font-bold">Payment</h2>
              {order ? <p className="text-sm text-zinc-600">Pay securely with UPI, cards, netbanking or wallets via our secure payment partner.</p> : (
                <>
                  {quote?.delivery.expressAvailable && !token && (
                    <fieldset className="grid gap-2 sm:grid-cols-2" aria-label="Delivery speed">
                      {(["STANDARD", "EXPRESS"] as const).map((sp) => (
                        <label key={sp} className={cn("flex cursor-pointer items-center gap-3 rounded-2xl border-2 p-3 text-sm", speed === sp ? "border-primary bg-primary/5" : "border-zinc-200")}>
                          <input type="radio" name="speed" className="accent-primary" checked={speed === sp} onChange={() => setSpeed(sp)} />
                          <span className="flex-1"><span className="block font-semibold">{sp === "STANDARD" ? "Standard delivery" : "Express delivery"}</span>
                            <span className="text-zinc-600">{sp === "STANDARD" ? (quote.delivery.standardChargePaise ? inr(quote.delivery.standardChargePaise) : "Free") : quote.delivery.expressChargePaise != null ? inr(quote.delivery.expressChargePaise) : ""}{speed === sp ? ` · ${quote.delivery.etaText}` : ""}</span></span>
                        </label>
                      ))}
                    </fieldset>
                  )}
                  {wq && wq.usable && wq.balancePaise > 0 && !token && (
                    <label className={cn("flex cursor-pointer items-start gap-3 rounded-2xl border-2 p-4", useWallet ? "border-primary bg-primary/5" : "border-zinc-200")} data-testid="use-wallet">
                      <input type="checkbox" className="mt-1 h-4 w-4 accent-primary" checked={useWallet} onChange={(e) => setUseWallet(e.target.checked)} />
                      <span className="min-w-0 flex-1"><span className="block font-semibold">Use {wq.label}</span>
                        <span className="block text-sm text-zinc-600">Balance {inr(wq.balancePaise)}{wq.promoPaise > 0 ? ` (${inr(wq.cashPaise)} cash + ${inr(wq.promoPaise)} promo)` : ""}</span>
                        {useWallet && wq.appliedPaise > 0 && <span className="mt-0.5 block text-sm font-semibold text-success" data-testid="wallet-applied">{inr(wq.appliedPaise)} will be paid from your wallet{wq.coversAll ? " — nothing left to pay" : ""}</span>}
                        {useWallet && quoted.some((m) => m.eligible && m.code !== "ONLINE" && (m.walletPaise ?? 0) === 0) && !wq.allowWithCod && <span className="block text-xs text-zinc-500">Cash on delivery can&apos;t be combined with {wq.label}.</span>}</span>
                    </label>
                  )}
                  {wq && !wq.usable && wq.reason && wq.reason !== "Not available" && wq.reason !== "No balance yet" && <p className="text-xs text-zinc-500" data-testid="wallet-reason">{wq.reason}</p>}
                  {coversAll ? <p className="rounded-2xl border-2 border-primary bg-primary/5 p-4 text-sm font-semibold text-secondary" data-testid="wallet-covers-all">Your {wq!.label} pays for this whole order. No other payment needed.</p> : null}
                  <fieldset className={cn("space-y-3", coversAll && "hidden")} aria-label="Payment method" data-testid="payment-methods">
                    {!quote && !quoteError && <Skeleton className="h-20 w-full rounded-2xl" />}
                    {quoteError && !quote && <p role="alert" className="text-sm text-error">{(quoteError as Error).message} <button type="button" className="underline" onClick={() => requote()}>Try again</button></p>}
                    {quoted.map((m) => {
                      const on = chosenMethod === m.code;
                      const w = walletOn ? (m.walletPaise ?? 0) : 0;
                      const sub = m.code === "PARTIAL_COD" ? `Pay ${inr(m.payNowPaise)} now · ${inr(m.dueOnDeliveryPaise)} on delivery`
                        : m.code === "COD" ? `${inr(m.dueOnDeliveryPaise)} on delivery${m.feePaise ? ` · includes ${inr(m.feePaise)} ${m.feeLabel ?? "COD handling fee"}` : ""}`
                        : `${inr(m.payNowPaise)} now${m.savingPaise ? ` · you save ${inr(m.savingPaise)}` : ""}`;
                      return (
                        <label key={m.code} data-testid={`pm-${m.code}`} className={cn("relative flex items-start gap-3 rounded-2xl border-2 p-4", m.eligible ? "cursor-pointer" : "cursor-not-allowed opacity-60", on && m.eligible ? "border-primary bg-primary/5" : "border-zinc-200")}>
                          {m.isPrimary && m.eligible && <span className="absolute -top-2.5 right-4 rounded-full bg-primary px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-white">Recommended</span>}
                          <input type="radio" name="pm" className="mt-1 accent-primary" checked={on && m.eligible} disabled={!m.eligible || !!token} onChange={() => setMethod(m.code)} />
                          {m.iconUrl && /* eslint-disable-next-line @next/next/no-img-element */ <img src={m.iconUrl} alt="" className="h-8 w-8 shrink-0 rounded object-contain" />}
                          <span className="min-w-0 flex-1">
                            <span className="block font-semibold">{m.label}</span>
                            {m.description && <span className="block text-sm text-zinc-600">{m.description.replace(/₹?\{amount\}/g, inr(m.payNowPaise))}</span>}
                            <span className={cn("mt-0.5 block text-sm", m.eligible ? "text-zinc-700" : "text-error")}>{m.eligible ? sub : m.reason ?? "Not available for this order"}</span>
                            {m.eligible && w > 0 && <span className="block text-xs text-zinc-500">after {inr(w)} from {wq?.label}</span>}
                            {m.eligible && m.code === "ONLINE" && m.savingPaise > 0 && <span className="mt-1 inline-block rounded-full bg-success/10 px-2 py-0.5 text-xs font-semibold text-success">Save {inr(m.savingPaise)} by paying online</span>}
                          </span>
                        </label>
                      );
                    })}
                    {quoted.some((m) => m.code !== "ONLINE" && m.eligible) && <p className="text-xs text-zinc-500">Cash on delivery orders are confirmed on WhatsApp before dispatch.</p>}
                  </fieldset>
                </>
              )}
              {token && <p className="text-sm text-success">Advance of {formatINR(token.tokenAmount)} received. Finish placing your order below.</p>}
              {error && <p role="alert" className="rounded-xl bg-error/10 p-3 text-sm text-error">{error}</p>}
              <div className="flex gap-3">
                {!order && <Button variant="outline" onClick={() => goto(1)} disabled={busy || !!token}>Back</Button>}
                <Button size="lg" loading={busy} disabled={busy || (!order && !token && ((!chosenQuote?.eligible && !coversAll) || quoting))} onClick={place} data-testid="place-order">
                  {order ? "Retry payment" : token ? "Place order" : coversAll ? `Place order · paid with ${wq!.label}` : !chosenQuote ? "Loading…" : chosenMethod === "PARTIAL_COD" ? `Pay ${inr(chosenQuote.payNowPaise)} & place order` : chosenMethod === "COD" ? `Place order · ${inr(chosenQuote.dueOnDeliveryPaise)} on delivery` : `Pay ${inr(chosenQuote.payNowPaise)}`}
                </Button>
              </div>
              {order && <p className="text-xs text-zinc-500">Order {order.orderNumber} is created and awaiting payment. You can also find it under <Link href="/account/orders" className="underline">your orders</Link>.</p>}
            </>
          )}
        </section>
        {cart && !order && <aside className="card h-fit p-5"><h2 className="mb-4 font-display font-bold">Summary</h2><CartSummary cart={cart} quote={step >= 1 ? quote : null} /></aside>}
      </div>
    </div>
  );
}
