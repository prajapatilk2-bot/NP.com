import { apiFetch, unwrap } from "@/lib/api/client";

export interface AuthBatch {
  id: string;
  name: string;
  skuId: string | null;
  status: "ACTIVE" | "EXPIRED" | "REVOKED";
  codeCount: number;
  verifiedCount: number;
  flaggedCount: number;
  expiresAt: string;
  createdAt: string;
}

export interface AuthStats {
  totalBatches: number;
  activeBatches: number;
  totalCodes: number;
  verifiedCodes: number;
  flaggedCodes: number;
}

export interface ScanLog {
  id: string;
  codeId: string;
  ip: string | null;
  country: string | null;
  result: string;
  scannedAt: string;
}

export interface GenerateBatchPayload {
  name: string;
  skuId?: string;
  productionDate: string;
  codeCount: number;
  shelfLifeDays?: number;
  bufferDays?: number;
}

export interface BatchResult {
  batch: AuthBatch;
  codes: string[];
}

export const getAuthStats = () =>
  unwrap(apiFetch<AuthStats>("/admin/product-auth/stats"));

export const listAuthBatches = (page = 1, limit = 20) =>
  unwrap(apiFetch<{ data: AuthBatch[]; total: number }>(`/admin/product-auth/batches?page=${page}&limit=${limit}`));

export const generateAuthBatch = (payload: GenerateBatchPayload) =>
  unwrap(apiFetch<BatchResult>("/admin/product-auth/batches", { method: "POST", body: JSON.stringify(payload) }));

export const expireAuthBatch = (id: string) =>
  unwrap(apiFetch<AuthBatch>(`/admin/product-auth/batches/${id}/expire`, { method: "DELETE" }));

export const getAuthScanLogs = (page = 1, limit = 20) =>
  unwrap(apiFetch<{ data: ScanLog[]; total: number }>(`/admin/product-auth/scan-logs?page=${page}&limit=${limit}`));
