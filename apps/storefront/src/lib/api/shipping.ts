import { apiFetch, qs } from "./client";

export interface PartialCodConfig { enabled: boolean; type: "fixed" | "percentage"; amount: number; label: string; codEnabled: boolean }

/** Resolved against the cart total (needed for percentage mode). */
export const getPartialCodConfig = (cartTotal: number) => apiFetch<PartialCodConfig>(`/shipping/partial-cod-config${qs({ amount: cartTotal })}`, { cache: "no-store", auth: false });
