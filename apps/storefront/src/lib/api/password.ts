import { apiFetch } from "./client";

export const forgotPassword = (email: string) => apiFetch<{ message: string }>("/auth/forgot-password", { cache: "no-store", method: "POST", body: { email }, auth: false });
export const resetPassword = (token: string, newPassword: string) => apiFetch<{ message: string }>("/auth/reset-password", { cache: "no-store", method: "POST", body: { token, newPassword }, auth: false });
