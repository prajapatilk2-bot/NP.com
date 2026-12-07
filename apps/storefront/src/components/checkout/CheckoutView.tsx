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
import { getPartialCodConfig } from "@/lib/api/shipping";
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
  // Payment option: partial COD (token now, rest on delivery) is preferred; full COD / prepaid always available.
  type Method = "PARTIAL_COD" | "COD" | "PREPAID";
  const [method, setMethod] = useState<Method | null>(null);
  const [pendingRef] = useState(() => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Date.now())));
  // A paid token is kept so a failed order submission can be retried WITHOUT charging the customer again.
  const [token, setToken] = useState<Extract<TokenResult, { status: "paid" }> | null>(null);
  const { data: cod } = useSWR(step === 2 && cart ? ["partial-cod", cart.total] : null, async () => (await getPartialCodConfig(cart!.total)).data ?? null);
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
  const partialOn = !!cod?.enabled;
  const codOn = cod ? cod.codEnabled : false;
  const chosenMethod: Method = method ?? (partialOn ? "PARTIAL_COD" : "PREPAID");

  /** COD and partial COD: the order is created in one call; there is no further payment step on our side. */
  const placeCod = async (m: "COD" | "PARTIAL_COD") => {
    if (!cart?.id) { setError("Your cart could not be found."); return; }
    let t = token;
    if (m === "PARTIAL_COD" && !t) {
      const a = chosen ?? newAddress;
      const r = await payToken({ pendingRef, amount: cod!.amount, cartId: cart.id, contact: { name: a ? `${a.firstName} ${a.lastName}`.trim() : undefined, email: user?.email, phone: orderPhone || undefined },
        beforeRedirect: () => sessionStorage.setItem(RETURN_KEY, JSON.stringify({ addressId, newAddress })) }, user);
      if (r.status !== "paid") { setError(r.message); return; }
      t = r; setToken(r);
    }
    const r = await createOrder({ cartId: cart.id, ...addrBody(), paymentMethod: m, ...(m === "PARTIAL_COD" && t ? { tokenAmount: t.tokenAmount, tokenOrderId: t.tokenOrderId, ...(t.tokenPaymentId ? { tokenPaymentId: t.tokenPaymentId } : {}), ...(t.tokenSignature ? { tokenSignature: t.tokenSignature } : {}) } : {}) });
    if (r.error) { setError(m === "PARTIAL_COD" ? `${r.error.message} Your payment is safe — press the button again to retry, or contact support.` : r.error.message); return; }
    await refresh();
    router.replace(`/checkout/success/${r.data.orderNumber}`);
  };

  const place = async () => {
    if (placing || paying) return;
    saveWaOptIn();
    setError(null);
    setPlacing(true);
    try {
      if (!order && chosenMethod !== "PREPAID") { await placeCod(chosenMethod === "COD" && codOn ? "COD" : chosenMethod === "PARTIAL_COD" && partialOn ? "PARTIAL_COD" : "COD"); return; }
      if (order) { await payNow(order); return; }
      if (!cart?.id) { setError("Your cart could not be found."); return; }
      const r = await createOrder({ cartId: cart.id, ...(addressId ? { shippingAddressId: addressId, billingAddressId: addressId } : { shippingAddress: newAddress!, billingAddress: newAddress! }) });
      if (r.error) { setError(r.error.message); return; }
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
                <fieldset className="space-y-3" aria-label="Payment method">
                  {cod === undefined && <Skeleton className="h-20 w-full rounded-2xl" />}
                  {partialOn && cod && (
                    <label className={cn("relative block cursor-pointer rounded-2xl border-2 p-4", chosenMethod === "PARTIAL_COD" ? "border-primary bg-primary/5" : "border-zinc-200")}>
                      <span className="absolute -top-2.5 right-4 rounded-full bg-primary px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-white">Recommended</span>
                      <input type="radio" name="pm" className="mr-3 accent-primary" checked={chosenMethod === "PARTIAL_COD"} onChange={() => setMethod("PARTIAL_COD")} />
                      <span className="font-semibold">Pay {formatINR(cod.amount)} now + rest on delivery</span>
                      <span className="mt-1 block pl-6 text-sm text-zinc-600">Secure your order with a small advance{cart ? ` · ${formatINR(Math.max(0, cart.total - cod.amount))} due on delivery` : ""}</span>
                    </label>
                  )}
                  {codOn && (
                    <label className={cn("block cursor-pointer rounded-2xl border-2 p-4", chosenMethod === "COD" ? "border-primary bg-primary/5" : "border-zinc-200")}>
                      <input type="radio" name="pm" className="mr-3 accent-primary" checked={chosenMethod === "COD"} onChange={() => setMethod("COD")} />
                      <span className="font-semibold">Full Cash on Delivery</span>
                      <span className="mt-1 block pl-6 text-sm text-zinc-600">We will confirm your order on WhatsApp before dispatch.</span>
                    </label>
                  )}
                  <label className={cn("block cursor-pointer rounded-2xl border-2 p-4", chosenMethod === "PREPAID" ? "border-primary bg-primary/5" : "border-zinc-200")}>
                    <input type="radio" name="pm" className="mr-3 accent-primary" checked={chosenMethod === "PREPAID"} onChange={() => setMethod("PREPAID")} />
                    <span className="font-semibold">Pay Full Amount Now</span>
                    <span className="mt-1 block pl-6 text-sm text-zinc-600">UPI, cards, netbanking or wallets via our secure payment partner.</span>
                  </label>
                </fieldset>
              )}
              {token && <p className="text-sm text-success">Advance of {formatINR(token.tokenAmount)} received. Finish placing your order below.</p>}
              {error && <p role="alert" className="rounded-xl bg-error/10 p-3 text-sm text-error">{error}</p>}
              <div className="flex gap-3">
                {!order && <Button variant="outline" onClick={() => goto(1)} disabled={busy || !!token}>Back</Button>}
                <Button size="lg" loading={busy} disabled={busy || (!order && cod === undefined)} onClick={place}>
                  {order ? "Retry payment" : token ? "Place order" : chosenMethod === "PARTIAL_COD" && cod ? `Pay ${formatINR(cod.amount)} & place order` : chosenMethod === "COD" ? "Place order (Cash on Delivery)" : `Pay ${cart ? formatINR(cart.total) : ""}`}
                </Button>
              </div>
              {order && <p className="text-xs text-zinc-500">Order {order.orderNumber} is created and awaiting payment. You can also find it under <Link href="/account/orders" className="underline">your orders</Link>.</p>}
            </>
          )}
        </section>
        {cart && !order && <aside className="card h-fit p-5"><h2 className="mb-4 font-display font-bold">Summary</h2><CartSummary cart={cart} /></aside>}
      </div>
    </div>
  );
}
