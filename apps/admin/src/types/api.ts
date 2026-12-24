import type { Paginated } from "@/lib/api/client";
export type { Paginated };

export type AdminRole = "SUPER_ADMIN" | "ADMIN" | "MANAGER" | "VIEWER";
export interface AdminUser { id: string; email: string; firstName: string; lastName: string; role: AdminRole; lastLoginAt: string | null; twoFaEnabled: boolean }

export type Money = string | number;
export type OrderStatus = "PENDING" | "CONFIRMED" | "PROCESSING" | "SHIPPED" | "DELIVERED" | "CANCELLED" | "REFUNDED" | "PARTIALLY_REFUNDED";
export type PaymentStatus = "PENDING" | "PAID" | "PARTIALLY_PAID" | "FAILED" | "REFUNDED" | "PARTIALLY_REFUNDED";
export type FulfillmentStatus = "UNFULFILLED" | "PARTIALLY_FULFILLED" | "FULFILLED" | "RETURNED";
export const ORDER_STATUSES: OrderStatus[] = ["PENDING", "CONFIRMED", "PROCESSING", "SHIPPED", "DELIVERED", "CANCELLED", "REFUNDED", "PARTIALLY_REFUNDED"];
export const PAYMENT_STATUSES: PaymentStatus[] = ["PENDING", "PAID", "PARTIALLY_PAID", "FAILED", "REFUNDED", "PARTIALLY_REFUNDED"];
export const FULFILLMENT_STATUSES: FulfillmentStatus[] = ["UNFULFILLED", "PARTIALLY_FULFILLED", "FULFILLED", "RETURNED"];
/** Mirrors the API's allowed transitions (the API is authoritative and re-validates). */
export const ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  PENDING: ["CONFIRMED", "CANCELLED"], CONFIRMED: ["PROCESSING", "CANCELLED"], PROCESSING: ["SHIPPED", "CANCELLED"],
  SHIPPED: ["DELIVERED"], DELIVERED: [], CANCELLED: [], REFUNDED: [], PARTIALLY_REFUNDED: [],
};

export interface ProductImage { id: string; url: string; altText: string | null; sortOrder: number; variantId?: string | null }
export interface ProductVariant {
  id: string; name: string; sku: string; price: Money; comparePrice: Money | null; costPrice?: Money | null;
  weight: Money | null; weightUnit?: string; isActive: boolean; lowStockThreshold: number; availableQuantity: number; inStock: boolean;
}
export interface CategoryRef { id: string; name: string; slug: string }
export interface Product {
  id: string; slug: string; name: string; description: string | null; shortDescription: string | null;
  isActive: boolean; isFeatured: boolean; metaTitle: string | null; metaDescription: string | null; metaKeywords?: string | null; ogImage?: string | null; canonicalUrl?: string | null; faqItems?: unknown; tags: string[];
  lengthCm?: number | null; widthCm?: number | null; heightCm?: number | null; weightGrams?: number | null;
  images: ProductImage[]; variants: ProductVariant[]; categories: CategoryRef[]; minPrice: number | null; inStock: boolean; createdAt: string;
}

export interface Category {
  id: string; slug: string; name: string; description: string | null; parentId: string | null; imageUrl: string | null; imageMediaId?: string | null;
  metaTitle: string | null; metaDescription: string | null; ogImage?: string | null; faqItems?: unknown; sortOrder: number; isActive: boolean;
  _count?: { productMaps: number }; children: Category[];
}

export interface Warehouse { id: string; name: string; address: Record<string, unknown>; isActive: boolean }
export interface InventoryRow {
  id: string; quantity: number; reservedQuantity: number; available: number; warehouse: { id: string; name: string };
  variant: { id: string; sku: string; name: string; lowStockThreshold: number; product: { id: string; name: string; slug: string } };
}
export interface LowStockRow { variantId: string; sku: string; variantName: string; productId: string; productName: string; lowStockThreshold: number; available: number }

export interface Address { firstName?: string; lastName?: string; addressLine1?: string; addressLine2?: string; city?: string; state?: string; pincode?: string; phone?: string; country?: string }
export interface OrderItem { id: string; name: string; sku?: string; imageUrl: string | null; quantity: number; price: Money; totalAmount: Money; variantName?: string | null }
export interface OrderListRow {
  id: string; orderNumber: string; status: OrderStatus; paymentStatus: PaymentStatus; fulfillmentStatus: FulfillmentStatus;
  totalAmount: Money; createdAt: string; guestEmail: string | null; customer: { id: string; email: string; firstName: string; lastName: string } | null; _count: { items: number };
}
export interface OrderDetail extends Omit<OrderListRow, "_count"> {
  subtotal: Money; discountAmount: Money; shippingAmount: Money; taxAmount: Money; trackingNumber: string | null; notes: string | null;
  /** Phase 5 (integer paise): how the order is paid and what is collected on delivery. */
  paymentMethod: "PREPAID" | "COD" | "PARTIAL_COD" | "WALLET"; walletPaise: number; walletCashPaise: number; walletPromoPaise: number; codFeePaise: number; prepaidDiscountPaise: number; advanceAmountPaise: number; codAmountPaise: number; deliverySpeed: "STANDARD" | "EXPRESS";
  shippingAddress: Address; billingAddress: Address; guestPhone: string | null;
  utmSource?: string | null; utmMedium?: string | null; utmCampaign?: string | null; utmContent?: string | null; utmTerm?: string | null;
  items: OrderItem[];
  payments: { id: string; provider: string; status: string; amount: Money; providerPaymentId: string | null; method: string | null; capturedAt: string | null }[];
  refunds: { id: string; amount: Money; reason: string | null; status: string; createdAt: string }[];
  statusHistory: { id: string; fromStatus: OrderStatus | null; toStatus: OrderStatus; note: string | null; createdAt: string; createdBy: string | null }[];
  customer: { id: string; email: string; phone: string | null; firstName: string; lastName: string } | null;
  metadata: { internalNotes?: { note: string; adminId: string; createdAt: string }[] } | null;
}

export interface CustomerRow { id: string; email: string; phone: string | null; firstName: string; lastName: string; isActive: boolean; createdAt: string; churnScore?: number | null; predictedLtv?: number | null; rfmSegment?: string | null; _count: { orders: number } }
export interface CustomerDetail {
  id: string; email: string; phone: string | null; firstName: string; lastName: string; isActive: boolean; createdAt: string;
  marketingConsent: boolean; whatsappConsent: boolean;
  whatsappOptIn?: { optedIn: boolean; updatedAt: string | null; source: string | null };
  churnScore?: number | null; predictedLtv?: number | null; rfmRecency?: number | null; rfmFrequency?: number | null; rfmMonetary?: number | null; rfmSegment?: string | null; predictiveComputedAt?: string | null;
  addresses: (Address & { id: string; isDefault: boolean; label: string | null })[];
  orderSummary: { orderCount: number; lifetimeValue: string; lastOrderAt: string | null };
  recentOrders: { id: string; orderNumber: string; status: OrderStatus; paymentStatus: PaymentStatus; totalAmount: Money; createdAt: string }[];
  wishlist: { addedAt: string; product: { id: string; name: string; slug: string; isActive: boolean; images: { url: string }[] } }[];
}

export type CouponType = "PERCENTAGE" | "FIXED_AMOUNT" | "FREE_SHIPPING";
export interface Coupon {
  id: string; code: string; name: string; type: CouponType; value: Money; minimumOrderAmount: Money | null; maximumDiscountAmount: Money | null;
  usageLimit: number | null; usedCount: number; perCustomerLimit: number | null; isActive: boolean; startsAt: string | null; endsAt: string | null;
}
export interface CouponUsage { id: string; usedAt: string; discountAmount?: Money; order: { id: string; orderNumber: string; totalAmount: Money }; customer: { id: string; email: string; firstName: string; lastName: string } | null }

export interface CmsPage { id: string; slug: string; title: string; status: string; publishAt: string | null; isPublished: boolean; isHomepage: boolean; sections: unknown[]; blocks: unknown[]; metaTitle: string | null; metaDescription: string | null; seoTitle: string | null; seoDescription: string | null; ogImageMediaId: string | null; noindex: boolean; showHeader: boolean; showFooter: boolean; layout: string; version: number; updatedAt: string }
export interface Banner { id: string; name: string; imageUrl: string; mobileImageUrl: string | null; imageMediaId?: string | null; mobileImageMediaId?: string | null; tabletImageUrl?: string | null; tabletImageMediaId?: string | null; imageMedia?: { kind: "IMAGE" | "VIDEO"; posterUrl?: string | null } | null; linkUrl: string | null; altText: string | null; isActive: boolean; sortOrder: number; startsAt: string | null; endsAt: string | null; targetSegmentId?: string | null }
export interface NavMenu { id: string; name: string; location: "header" | "footer" | "mobile"; items: { label?: string; href?: string; url?: string; sortOrder?: number; children?: unknown[] }[]; config?: Record<string, unknown>; isActive: boolean }

export interface AnalyticsSummary { pageViewsToday: number; ordersToday: number; revenueToday: string; activeVisitorsLast30min: number; sessionsToday: number; newCustomersToday: number; topProducts: { productId: string | null; name: string | null; slug: string | null; events: number }[] }
export interface VisitorEvent { id: string; eventType: string; pageUrl: string; anonymousId: string; customerId: string | null; createdAt: string }
export const EVENT_TYPES = ["PAGE_VIEW", "PRODUCT_VIEW", "PRODUCT_IMAGE_CLICK", "SEARCH", "FILTER_APPLIED", "SCROLL_DEPTH", "ADD_TO_CART", "REMOVE_FROM_CART", "WISHLIST_ADD", "WISHLIST_REMOVE", "CHECKOUT_STARTED", "CHECKOUT_STEP", "PURCHASE", "CAMPAIGN_CLICK", "CAMPAIGN_IMPRESSION"];

export interface AuditLog {
  id: string; action: string; entity: string; entityId: string | null; before: unknown; after: unknown; ipAddress: string | null; createdAt: string;
  adminUser: { id: string; email: string; firstName: string; lastName: string } | null;
}
export type SettingsMap = Record<string, string>;

// ─── Membership ──────────────────────────────────────────────────────────────

export interface MembershipPlan {
  id: string;
  name: string;
  slug: string;
  price: string;
  durationMonths: number;
  isActive: boolean;
  brandingColor: string | null;
  welcomeMessage: string | null;
  benefits: any[];
  customBenefitDescriptions: Record<string, string>;
  createdAt: string;
  updatedAt: string;
  subscriberCount?: number;
}

export interface MembershipSubscription {
  id: string;
  customerId: string;
  planId: string;
  startDate: string;
  endDate: string | null;
  isActive: boolean;
  autoRenew: boolean;
  createdAt: string;
  customerName: string | null;
  customerEmail: string | null;
  planName: string | null;
}

export interface MemberProductPrice {
  id: string;
  productId: string;
  memberPrice: string | null;
  isFreeForMembers: boolean;
  freeForMembersStartDate: string | null;
  freeForMembersEndDate: string | null;
  createdAt: string;
  updatedAt: string;
  productName: string | null;
  productSlug: string | null;
}

export interface MembershipStats {
  totalPlans: number;
  activePlans: number;
  totalSubscribers: number;
  activeSubscribers: number;
  monthlyRevenue: number;
  expiringSoon: number;
}

export interface CreateMembershipPlanInput {
  slug: string;
  name: string;
  price: string;
  durationMonths?: number;
  isActive?: boolean;
  brandingColor?: string;
  welcomeMessage?: string;
  benefits?: any[];
  customBenefitDescriptions?: Record<string, string>;
}

export interface UpdateMembershipPlanInput {
  name?: string;
  price?: string;
  durationMonths?: number;
  isActive?: boolean;
  brandingColor?: string;
  welcomeMessage?: string;
  benefits?: any[];
  customBenefitDescriptions?: Record<string, string>;
}

export interface CreateSubscriptionInput {
  planId: string;
  autoRenew?: boolean;
}

export interface CancelSubscriptionInput {
  refund?: boolean;
}

export interface MemberProductPriceInput {
  productId: string;
  memberPrice?: string | null;
  isFreeForMembers?: boolean;
  freeForMembersStartDate?: Date | null;
  freeForMembersEndDate?: Date | null;
}

export interface PlanQuery {
  page?: number;
  limit?: number;
  search?: string;
  isActive?: boolean;
}

export interface SubscriptionQuery {
  page?: number;
  limit?: number;
  customerId?: string;
  planId?: string;
  isActive?: boolean;
}

export interface MemberProductPriceQuery {
  page?: number;
  limit?: number;
  isFreeForMembers?: boolean;
}

