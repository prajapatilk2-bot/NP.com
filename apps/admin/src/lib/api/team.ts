import { apiFetch, qs, type Paginated } from "./client";

export type PermissionLevel = "write" | "read" | "none";

export const ADMIN_SECTIONS = [
  "dashboard",
  "products",
  "categories",
  "inventory",
  "orders",
  "customers",
  "coupons",
  "shipping",
  "segments",
  "advertising",
  "automation",
  "cms",
  "analytics",
  "reviews",
  "blog",
  "seo",
  "testimonials",
  "integrations",
  "settings",
  "audit_logs",
] as const;

export type AdminSection = (typeof ADMIN_SECTIONS)[number];

export const SECTION_LABELS: Record<AdminSection, string> = {
  dashboard: "Dashboard",
  products: "Products",
  categories: "Categories",
  inventory: "Inventory",
  orders: "Orders",
  customers: "Customers",
  coupons: "Coupons",
  shipping: "Shipping",
  segments: "Segments",
  advertising: "Advertising",
  automation: "Automation",
  cms: "CMS Pages",
  analytics: "Analytics",
  reviews: "Reviews",
  blog: "Blog",
  seo: "SEO",
  testimonials: "Testimonials",
  integrations: "Integrations",
  settings: "Settings",
  audit_logs: "Audit Logs",
};

export type AdminRole = "SUPER_ADMIN" | "ADMIN" | "MANAGER" | "VIEWER";

export interface AdminUserRow {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: AdminRole;
  isActive: boolean;
  permissions: Record<string, string> | null;
  resolvedPermissions: Record<AdminSection, PermissionLevel>;
  twoFaEnabled: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateAdminUserPayload {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  role: AdminRole;
  permissions?: Record<string, PermissionLevel>;
}

export interface UpdateAdminUserPayload {
  firstName?: string;
  lastName?: string;
  role?: AdminRole;
  isActive?: boolean;
  permissions?: Record<string, PermissionLevel> | null;
  password?: string;
}

export interface AdminUserQuery {
  page?: number;
  limit?: number;
  role?: AdminRole;
  search?: string;
  isActive?: boolean;
}

export const listTeam = (q: AdminUserQuery = {}) =>
  apiFetch<Paginated<AdminUserRow>>(`/admin/team${qs(q)}`);

export const getTeamMember = (id: string) =>
  apiFetch<AdminUserRow>(`/admin/team/${id}`);

export const createTeamMember = (data: CreateAdminUserPayload) =>
  apiFetch<AdminUserRow>("/admin/team", { method: "POST", body: JSON.stringify(data) });

export const updateTeamMember = (id: string, data: UpdateAdminUserPayload) =>
  apiFetch<AdminUserRow>(`/admin/team/${id}`, { method: "PATCH", body: JSON.stringify(data) });

export const activateTeamMember = (id: string) =>
  apiFetch<AdminUserRow>(`/admin/team/${id}/activate`, { method: "PATCH" });

export const deactivateTeamMember = (id: string) =>
  apiFetch<AdminUserRow>(`/admin/team/${id}/deactivate`, { method: "PATCH" });

export const deleteTeamMember = (id: string) =>
  apiFetch<{ success: boolean }>(`/admin/team/${id}`, { method: "DELETE" });
