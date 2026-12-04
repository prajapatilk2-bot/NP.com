import type { Address, AddressInput, Customer, WishlistEntry } from "@/types/api";
import { apiFetch } from "./client";

const NS = { cache: "no-store" as const };
export type AddressPayload = AddressInput & { label?: string; isDefault?: boolean };

export const getProfile = () => apiFetch<Customer>("/customers/me", NS);
export const updateProfile = (input: { firstName?: string; lastName?: string; phone?: string }) => apiFetch<Customer>("/customers/me", { ...NS, method: "PATCH", body: input });
export const changePassword = (currentPassword: string, newPassword: string) => apiFetch<{ message: string }>("/customers/me/password", { ...NS, method: "PATCH", body: { currentPassword, newPassword } });

export const getAddresses = () => apiFetch<Address[]>("/customers/me/addresses", NS);
export const createAddress = (input: AddressPayload) => apiFetch<Address>("/customers/me/addresses", { ...NS, method: "POST", body: input });
export const updateAddress = (id: string, input: Partial<AddressPayload>) => apiFetch<Address>(`/customers/me/addresses/${encodeURIComponent(id)}`, { ...NS, method: "PATCH", body: input });
export const deleteAddress = (id: string) => apiFetch<{ id: string; deleted: boolean }>(`/customers/me/addresses/${encodeURIComponent(id)}`, { ...NS, method: "DELETE" });
export const setDefaultAddress = (id: string) => apiFetch<Address>(`/customers/me/addresses/${encodeURIComponent(id)}/default`, { ...NS, method: "PATCH" });

export const getWishlist = () => apiFetch<WishlistEntry[]>("/customers/me/wishlist", NS);
export const addToWishlist = (productId: string) => apiFetch<unknown>("/customers/me/wishlist", { ...NS, method: "POST", body: { productId } });
export const removeFromWishlist = (productId: string) => apiFetch<unknown>(`/customers/me/wishlist/${encodeURIComponent(productId)}`, { ...NS, method: "DELETE" });
