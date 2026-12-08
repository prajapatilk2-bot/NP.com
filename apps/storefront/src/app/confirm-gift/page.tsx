"use client";

import { useEffect, useState, useTransition, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";

type State = "LOADING" | "VALID" | "SUCCESS" | "EXPIRED" | "ERROR";

interface ConfirmInfo {
  giftOrderId: string;
  customerName: string;
  birthdayYear: number;
  status: string;
}

const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api";

export default function ConfirmGiftPage() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token") ?? "";

  const [pageState, setPageState] = useState<State>("LOADING");
  const [info, setInfo] = useState<ConfirmInfo | null>(null);
  const [errorMsg, setErrorMsg] = useState("");
  const [isPending, startTransition] = useTransition();

  const [address, setAddress] = useState({
    firstName: "",
    lastName: "",
    addressLine1: "",
    addressLine2: "",
    city: "",
    state: "",
    pincode: "",
    phone: "",
  });

  useEffect(() => {
    if (!token) {
      setPageState("ERROR");
      setErrorMsg("No confirmation token found in the link.");
      return;
    }

    fetch(`${API}/public/birthday/confirm-info?token=${encodeURIComponent(token)}`)
      .then(async (res) => {
        if (res.status === 400 || res.status === 404) {
          const body = (await res.json().catch(() => ({}))) as { message?: string };
          const msg = body.message ?? "Invalid or expired link.";
          if (msg.toLowerCase().includes("expired")) {
            setPageState("EXPIRED");
          } else {
            setPageState("ERROR");
            setErrorMsg(msg);
          }
        } else if (res.ok) {
          const data = (await res.json()) as ConfirmInfo;
          setInfo(data);
          setAddress((a) => ({ ...a, firstName: data.customerName.split(" ")[0] ?? "", lastName: data.customerName.split(" ").slice(1).join(" ") }));
          setPageState("VALID");
        } else {
          setPageState("ERROR");
          setErrorMsg("Something went wrong. Please try again later.");
        }
      })
      .catch(() => {
        setPageState("ERROR");
        setErrorMsg("Unable to load your gift details. Please check your connection.");
      });
  }, [token]);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      try {
        const res = await fetch(`${API}/public/birthday/confirm`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token, address }),
        });
        if (res.ok) {
          setPageState("SUCCESS");
        } else {
          const body = (await res.json().catch(() => ({}))) as { message?: string };
          setErrorMsg(body.message ?? "Confirmation failed. Please try again.");
        }
      } catch {
        setErrorMsg("Network error. Please try again.");
      }
    });
  }

  if (pageState === "LOADING") {
    return (
      <main className="flex min-h-[60vh] items-center justify-center">
        <div className="text-center space-y-3">
          <div className="inline-block h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
          <p className="text-sm text-gray-500">Loading your birthday gift details…</p>
        </div>
      </main>
    );
  }

  if (pageState === "SUCCESS") {
    return (
      <main className="flex min-h-[60vh] items-center justify-center px-4">
        <div className="w-full max-w-md rounded-2xl border border-green-200 bg-green-50 p-8 text-center space-y-4">
          <div className="text-5xl">🎁</div>
          <h1 className="text-2xl font-bold text-green-800">Gift Confirmed!</h1>
          <p className="text-green-700 text-sm">
            Your birthday gift is on its way! We'll send you a shipping confirmation once it's dispatched.
          </p>
        </div>
      </main>
    );
  }

  if (pageState === "EXPIRED") {
    return (
      <main className="flex min-h-[60vh] items-center justify-center px-4">
        <div className="w-full max-w-md rounded-2xl border border-orange-200 bg-orange-50 p-8 text-center space-y-4">
          <div className="text-5xl">⏰</div>
          <h1 className="text-2xl font-bold text-orange-800">Link Expired</h1>
          <p className="text-orange-700 text-sm">
            This confirmation link has expired. Please contact our support team if you'd still like your birthday gift.
          </p>
          <a href="/contact" className="inline-block rounded-lg bg-orange-800 px-4 py-2 text-sm font-medium text-white hover:bg-orange-700">
            Contact Support
          </a>
        </div>
      </main>
    );
  }

  if (pageState === "ERROR") {
    return (
      <main className="flex min-h-[60vh] items-center justify-center px-4">
        <div className="w-full max-w-md rounded-2xl border border-red-200 bg-red-50 p-8 text-center space-y-4">
          <div className="text-5xl">❌</div>
          <h1 className="text-2xl font-bold text-red-800">Something went wrong</h1>
          <p className="text-red-700 text-sm">{errorMsg || "Please try again or contact support."}</p>
        </div>
      </main>
    );
  }

  // VALID — show address form
  return (
    <main className="flex min-h-[60vh] items-center justify-center px-4 py-10">
      <div className="w-full max-w-lg space-y-6">
        <div className="text-center space-y-2">
          <div className="text-5xl">🎂</div>
          <h1 className="text-2xl font-bold">Happy Birthday, {info?.customerName.split(" ")[0]}!</h1>
          <p className="text-sm text-gray-500">
            Confirm your delivery address and we'll send your birthday gift right to your door.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <Field label="First Name" value={address.firstName} onChange={(v) => setAddress((a) => ({ ...a, firstName: v }))} required />
            <Field label="Last Name" value={address.lastName} onChange={(v) => setAddress((a) => ({ ...a, lastName: v }))} required />
          </div>
          <Field label="Address Line 1" value={address.addressLine1} onChange={(v) => setAddress((a) => ({ ...a, addressLine1: v }))} required />
          <Field label="Address Line 2 (optional)" value={address.addressLine2} onChange={(v) => setAddress((a) => ({ ...a, addressLine2: v }))} />
          <div className="grid grid-cols-2 gap-3">
            <Field label="City" value={address.city} onChange={(v) => setAddress((a) => ({ ...a, city: v }))} required />
            <Field label="State" value={address.state} onChange={(v) => setAddress((a) => ({ ...a, state: v }))} required />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Pincode" value={address.pincode} onChange={(v) => setAddress((a) => ({ ...a, pincode: v }))} required />
            <Field label="Phone" value={address.phone} onChange={(v) => setAddress((a) => ({ ...a, phone: v }))} required />
          </div>

          {errorMsg && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{errorMsg}</p>}

          <button
            type="submit"
            disabled={isPending}
            className="w-full rounded-lg bg-primary py-3 font-semibold text-white disabled:opacity-60"
          >
            {isPending ? "Confirming…" : "Confirm Delivery Address"}
          </button>
        </form>
      </div>
    </main>
  );
}

function Field({
  label,
  value,
  onChange,
  required,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  required?: boolean;
}) {
  return (
    <div className="flex flex-col gap-1">
      <label className="text-xs font-medium text-gray-600">{label}</label>
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        required={required}
        className="rounded-lg border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
      />
    </div>
  );
}
