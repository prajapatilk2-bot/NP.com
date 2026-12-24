import type {
  MembershipPlan,
  MembershipSubscription,
  MemberProductPrice,
  MembershipStats,
  CreateMembershipPlanInput,
  UpdateMembershipPlanInput,
  CreateSubscriptionInput,
  CancelSubscriptionInput,
  MemberProductPriceInput,
  PlanQuery,
  SubscriptionQuery,
  MemberProductPriceQuery,
} from "@/types/api";
import { apiFetch, qs, type Paginated } from "./client";

export const listMembershipPlans = (q: PlanQuery = {}) =>
  apiFetch<Paginated<MembershipPlan>>(`/admin/memberships/plans${qs({ ...q })}`);
export const getMembershipPlan = (id: string) =>
  apiFetch<MembershipPlan>(`/admin/memberships/plans/${id}`);
export const createMembershipPlan = (i: CreateMembershipPlanInput) =>
  apiFetch<MembershipPlan>("/admin/memberships/plans", { method: "POST", body: i });
export const updateMembershipPlan = (id: string, i: Partial<UpdateMembershipPlanInput>) =>
  apiFetch<MembershipPlan>(`/admin/memberships/plans/${id}`, { method: "PATCH", body: i });
export const deleteMembershipPlan = (id: string) =>
  apiFetch<unknown>(`/admin/memberships/plans/${id}`, { method: "DELETE" });
export const listMembershipSubscriptions = (q: SubscriptionQuery = {}) =>
  apiFetch<Paginated<MembershipSubscription>>(`/admin/memberships/subscribers${qs({ ...q })}`);
export const cancelMembershipSubscription = (id: string, dto: CancelSubscriptionInput) =>
  apiFetch<MembershipSubscription>(`/admin/memberships/subscribers/${id}/cancel`, { method: "POST", body: dto });
export const renewMembershipSubscription = (id: string) =>
  apiFetch<MembershipSubscription>(`/admin/memberships/subscribers/${id}/renew`, { method: "POST" });
export const listMemberProductPrices = (q: MemberProductPriceQuery = {}) =>
  apiFetch<Paginated<MemberProductPrice>>(`/admin/memberships/product-pricing${qs({ ...q })}`);
export const setMemberProductPrice = (i: MemberProductPriceInput) =>
  apiFetch<MemberProductPrice>("/admin/memberships/product-pricing", { method: "POST", body: i });
export const deleteMemberProductPrice = (productId: string) =>
  apiFetch<unknown>(`/admin/memberships/product-pricing/${productId}`, { method: "DELETE" });
export const getMembershipStats = () =>
  apiFetch<MembershipStats>("/admin/memberships/stats");
