"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

export default function VerifyPage() {
  const [code, setCode] = useState("");
  const router = useRouter();

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = code.trim().toUpperCase();
    if (trimmed) router.push(`/verify/${encodeURIComponent(trimmed)}`);
  }

  return (
    <main className="flex min-h-[60vh] items-center justify-center px-4">
      <div className="w-full max-w-md space-y-6 text-center">
        <div className="space-y-2">
          <h1 className="text-2xl font-bold">Verify Product Authenticity</h1>
          <p className="text-muted-foreground text-sm">
            Enter the authentication code printed on your product packaging.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-3">
          <input
            type="text"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="Enter 12-character code"
            maxLength={16}
            className="w-full rounded-lg border px-4 py-3 text-center font-mono text-lg uppercase tracking-widest focus:outline-none focus:ring-2 focus:ring-primary"
            autoFocus
            autoComplete="off"
            spellCheck={false}
          />
          <button
            type="submit"
            disabled={code.trim().length < 4}
            className="rounded-lg bg-primary px-4 py-3 font-semibold text-white disabled:opacity-50"
          >
            Verify
          </button>
        </form>

        <p className="text-muted-foreground text-xs">
          Scan the QR code on your product, or type the code manually above.
        </p>
      </div>
    </main>
  );
}
