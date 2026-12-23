import { BASE, apiFetch, qs } from "./client";
import { getToken } from "@/lib/token";

/** Admin → NutroPact Cash. All money is integer paise. */
export type WalletBucket = "CASH" | "PROMO";
export type WalletTxType = "CREDIT_TOPUP" | "CREDIT_REFUND" | "CREDIT_CASHBACK" | "CREDIT_REFERRAL" | "CREDIT_BIRTHDAY" | "CREDIT_ADMIN" | "DEBIT_ORDER" | "DEBIT_EXPIRY" | "DEBIT_ADMIN" | "DEBIT_REVERSAL";
export const TX_TYPES: WalletTxType[] = ["CREDIT_TOPUP", "CREDIT_REFUND", "CREDIT_CASHBACK", "CREDIT_REFERRAL", "CREDIT_BIRTHDAY", "CREDIT_ADMIN", "DEBIT_ORDER", "DEBIT_EXPIRY", "DEBIT_ADMIN", "DEBIT_REVERSAL"];

export interface BonusTier { minPaise: number; type: "FLAT" | "PERCENT"; flatPaise: number; percentBp: number; maxPaise: number | null }
export interface WalletConfig {
  topup: { enabled: boolean; minPaise: number; maxPaise: number; bonusTiers: BonusTier[] };
  usage: { cashMaxPercentBp: number; promoMaxPercentBp: number; allowWithCod: boolean };
  promo: { expiryDays: number };
  cashback: { enabled: boolean; percentBp: number; capPaise: number | null; minOrderPaise: number | null; returnWindowDays: number; startsAt: string | null };
  refunds: { defaultDestination: "ORIGINAL" | "WALLET" };
  referral: { enabled: boolean; referrerRewardPaise: number; refereeRewardPaise: number; minOrderPaise: number; startsAt: string | null };
  birthday: { enabled: boolean; amountPaise: number; expiryDays: number };
  access: { audience: "EVERYONE" | "STAFF" };
  unpaidRelease: { enabled: boolean; afterMinutes: number };
  adminLimits: { adminMaxPaise: number };
}
export interface WalletSettings { enabled: boolean; label: string; description: string | null; config: WalletConfig }

export interface LedgerRow {
  id: string; type: WalletTxType; bucket: WalletBucket; amountPaise: number; balanceAfterPaise: number; referenceType: string | null; referenceId: string | null;
  expiresAt: string | null; remainingForExpiryPaise: number | null; note: string | null; createdAt: string; idempotencyKey?: string; createdBy?: string | null;
  wallet?: { customerId: string; customer: { email: string; firstName: string; lastName: string } };
}
export interface LedgerPage { data: LedgerRow[]; meta: { total: number; page: number; limit: number; totalPages: number } }
export interface LedgerFilter { type?: string; bucket?: string; direction?: string; from?: string; to?: string; page?: number; limit?: number; customerId?: string }

export interface Reconcile { wallets: number; ok: boolean; problems: { customerId: string; problem: string }[] }
export interface WalletDashboard {
  liability: { cashPaise: number; promoPaise: number; totalPaise: number; wallets: number; funded: number; frozen: number };
  period: { topupsPaise: number; topupBonusPaise: number; cashbackPaise: number; referralPaise: number; birthdayPaise: number; refundsPaise: number; adminCreditsPaise: number; spentOnOrdersPaise: number; expiredPaise: number; adminDebitsPaise: number };
  topBalances: { customerId: string; email: string; name: string; cashPaise: number; promoPaise: number; status: string }[];
  reconcile: Reconcile;
}
export interface CustomerWallet {
  customer: { id: string; email: string; firstName: string; lastName: string; referralCode: string | null; referredById: string | null }; enabled: boolean;
  wallet: { id: string; cashPaise: number; promoPaise: number; balancePaise: number; status: "ACTIVE" | "FROZEN"; frozenReason: string | null } | null;
  topups: { id: string; amountPaise: number; bonusPaise: number; status: string; createdAt: string }[];
  audit: { id: string; action: string; createdAt: string; after: Record<string, unknown> | null; adminUser: { email: string } | null }[];
  reconciled: boolean; adminMaxPaise: number;
}

const B = "/admin/wallet";
export const getWalletSettings = () => apiFetch<WalletSettings>(`${B}/settings`);
export const saveWalletSettings = (body: { enabled?: boolean; label?: string; description?: string | null; config?: WalletConfig }) => apiFetch<WalletSettings>(`${B}/settings`, { method: "PUT", body });
export const getWalletDashboard = (from?: string, to?: string) => apiFetch<WalletDashboard>(`${B}/dashboard${qs({ from, to })}`);
export const getLedger = (f: LedgerFilter) => apiFetch<LedgerPage>(`${B}/transactions${qs({ ...f })}`);
export type WalletJobName = "cashback" | "referral" | "expiry" | "expiry-reminders" | "release-unpaid";
export const runWalletJob = (job: WalletJobName) => apiFetch<Record<string, unknown>>(`${B}/jobs/${job}/run`, { method: "POST" });

export const getCustomerWallet = (id: string) => apiFetch<CustomerWallet>(`/admin/customers/${id}/wallet`);
export const getCustomerLedger = (id: string, f: LedgerFilter) => apiFetch<LedgerPage>(`/admin/customers/${id}/wallet/transactions${qs({ ...f })}`);
export const adjustWallet = (id: string, body: { direction: "CREDIT" | "DEBIT"; bucket: WalletBucket; amountPaise: number; reason: string; requestId: string }) => apiFetch<unknown>(`/admin/customers/${id}/wallet/adjust`, { method: "POST", body });
export const freezeWallet = (id: string, reason: string) => apiFetch<unknown>(`/admin/customers/${id}/wallet/freeze`, { method: "POST", body: { reason } });
export const unfreezeWallet = (id: string) => apiFetch<unknown>(`/admin/customers/${id}/wallet/unfreeze`, { method: "POST" });
export const returnWalletPaid = (orderId: string, reason: string, amountPaise?: number) => apiFetch<unknown>(`/admin/payments/${orderId}/wallet-return`, { method: "POST", body: { reason, ...(amountPaise ? { amountPaise } : {}) } });

/** Ledger CSV (same filters) fetched with the admin token and handed to the browser as a file. */
export async function downloadLedgerCsv(f: LedgerFilter): Promise<string | null> {
  try {
    const res = await fetch(`${BASE}${B}/export.csv${qs({ ...f, page: undefined, limit: undefined })}`, { headers: { Authorization: `Bearer ${getToken() ?? ""}` }, cache: "no-store" });
    if (!res.ok) return "Could not export the ledger";
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement("a");
    a.href = url; a.download = "nutropact-cash-ledger.csv"; document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(url);
    return null;
  } catch { return "Network error. Check your connection."; }
}

export const TX_LABEL: Record<WalletTxType, string> = {
  CREDIT_TOPUP: "Top-up", CREDIT_REFUND: "Refund", CREDIT_CASHBACK: "Cashback", CREDIT_REFERRAL: "Referral reward", CREDIT_BIRTHDAY: "Birthday gift", CREDIT_ADMIN: "Admin credit",
  DEBIT_ORDER: "Order payment", DEBIT_EXPIRY: "Expired", DEBIT_ADMIN: "Admin debit", DEBIT_REVERSAL: "Reversal",
};
