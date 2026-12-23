import { apiFetch, qs } from "./client";

/** NutroPact Cash. Money is integer paise; the server decides every amount (limits, bonus, expiry). */
export type WalletBucket = "CASH" | "PROMO";
export type WalletTxType = "CREDIT_TOPUP" | "CREDIT_REFUND" | "CREDIT_CASHBACK" | "CREDIT_REFERRAL" | "CREDIT_BIRTHDAY" | "CREDIT_ADMIN" | "DEBIT_ORDER" | "DEBIT_EXPIRY" | "DEBIT_ADMIN" | "DEBIT_REVERSAL";

export interface WalletSummary {
  enabled: boolean; label: string; cashPaise: number; promoPaise: number; balancePaise: number; status: "ACTIVE" | "FROZEN";
  expiring: { id: string; paise: number; expiresAt: string; type: WalletTxType; note: string | null }[];
  topup: { enabled: boolean; minPaise: number; maxPaise: number; bonusTiers: { minPaise: number; type: "FLAT" | "PERCENT"; flatPaise: number; percentBp: number; maxPaise: number | null }[] };
  usage: { cashMaxPercentBp: number; promoMaxPercentBp: number; allowWithCod: boolean }; promoExpiryDays: number;
  referral: { code: string | null; referrerRewardPaise: number; refereeRewardPaise: number; minOrderPaise: number; invited: number; earnedPaise: number } | null;
}
export interface WalletTx { id: string; type: WalletTxType; bucket: WalletBucket; amountPaise: number; balanceAfterPaise: number; referenceType: string | null; referenceId: string | null; expiresAt: string | null; remainingForExpiryPaise: number | null; note: string | null; createdAt: string }
export interface WalletTxPage { data: WalletTx[]; meta: { total: number; page: number; limit: number; totalPages: number } }
export interface TxFilter { type?: string; bucket?: string; direction?: string; from?: string; to?: string; page?: number; limit?: number }

export const getWallet = () => apiFetch<WalletSummary>("/wallet/me", { cache: "no-store" });
export const getWalletTransactions = (f: TxFilter) => apiFetch<WalletTxPage>(`/wallet/me/transactions${qs({ ...f })}`, { cache: "no-store" });
export const createTopup = (amountPaise: number) => apiFetch<{ topupId: string; amountPaise: number; bonusPaise: number; gateway?: string; mode?: "sdk" | "redirect"; gatewayOrderId?: string; razorpayOrderId?: string; paymentUrl?: string; checkoutData?: Record<string, unknown>; publicKey?: string; keyId?: string; amount: number; currency: string }>("/wallet/me/topups", { cache: "no-store", method: "POST", body: { amountPaise } });
export const verifyTopup = (input: { topupId: string; gatewayOrderId: string; gatewayPaymentId?: string; signature?: string }) =>
  apiFetch<{ topupId: string; status: "PENDING" | "PAID" | "FAILED"; amountPaise: number; bonusPaise: number; balancePaise: number }>("/wallet/me/topups/verify", { cache: "no-store", method: "POST", body: input });

export const TX_LABEL: Record<WalletTxType, string> = {
  CREDIT_TOPUP: "Money added", CREDIT_REFUND: "Refund", CREDIT_CASHBACK: "Cashback", CREDIT_REFERRAL: "Referral reward", CREDIT_BIRTHDAY: "Birthday gift", CREDIT_ADMIN: "Credit from support",
  DEBIT_ORDER: "Used on an order", DEBIT_EXPIRY: "Expired", DEBIT_ADMIN: "Adjustment", DEBIT_REVERSAL: "Reversal",
};
