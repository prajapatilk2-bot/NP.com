import type { SignupConfig } from "@/types/api";
import { apiFetch } from "./client";

/** Registration form config (custom fields + verification rules). Cached 5 minutes on the server. */
export const getSignupConfig = () => apiFetch<SignupConfig>("/public/settings/signup", { revalidate: 300, auth: false });

export const verifyEmail = (token: string) => apiFetch<{ status: "VERIFIED" | "PENDING_PHONE_VERIFICATION"; email?: string; phone?: string }>("/auth/verify-email", { cache: "no-store", method: "POST", body: { token }, auth: false });
export const verifyPhone = (email: string, code: string) => apiFetch<{ status: "VERIFIED" }>("/auth/verify-phone", { cache: "no-store", method: "POST", body: { email, code }, auth: false });
export const resendVerification = (email: string, channel: "email" | "phone") => apiFetch<{ message: string }>("/auth/resend-verification", { cache: "no-store", method: "POST", body: { email, channel }, auth: false });
