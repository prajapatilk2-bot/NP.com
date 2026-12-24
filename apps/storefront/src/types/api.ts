// API response types (hand-written: @nutropact/shared-types is still an empty package).
// Prisma Decimal values are serialised as strings by the API; use toNumber() when doing maths.

export type Money = string | number;

/** Matches the Variant shape written by media.processor.ts */
export interface MediaVariant { w: number; url: string; format: string }
export interface MediaData {
  id: string;
  url: string;
  kind: "IMAGE" | "VIDEO";
  width: number | null;
  height: number | null;
  blurDataUrl: string | null;
  posterUrl: string | null;
  variants: MediaVariant[] | null;
  alt: string | null;
  focalX: number | null;
  focalY: number | null;
  mimeType: string | null;
  playback?: { autoplay: boolean; loop: boolean; muted: boolean } | null;
}

export interface Paginated<T> {
  data: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface ProductImage { id?: string; url: string; altText: string | null; sortOrder?: number; variantId?: string | null; media?: MediaData | null }

export interface ProductVariant {
  id: string;
  name: string;
  sku: string;
  price: Money;
  comparePrice: Money | null;
  attributes: Record<string, unknown>;
  lowStockThreshold: number;
  availableQuantity: number;
  inStock: boolean;
}

export interface CategoryRef { id: string; slug: string; name: string; parentId?: string | null }

export interface Product {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  shortDescription: string | null;
  isFeatured: boolean;
  metaTitle: string | null;
  metaDescription: string | null;
  metaKeywords?: string | null;
  ogImage?: string | null;
  canonicalUrl?: string | null;
  faqItems?: unknown;
  reviewCount?: number;
  averageRating?: number | null;
  tags: string[];
  images: ProductImage[];
  variants: ProductVariant[];
  categories: CategoryRef[];
  minPrice: number | null;
  maxPrice: number | null;
  inStock: boolean;
  memberPrice: number | null;
  isFreeForMembers: boolean;
  createdAt: string;
}

export interface Category {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  parentId: string | null;
  imageUrl: string | null;
  imageMedia?: MediaData | null;
  metaTitle: string | null;
  metaDescription: string | null;
  ogImage?: string | null;
  faqItems?: unknown;
  sortOrder: number;
  _count?: { productMaps: number };
  children?: Category[];
}

export interface CategoryDetail {
  category: Category;
  breadcrumbs: { id: string; slug: string; name: string }[];
  products: Paginated<Product>;
}

export interface Banner {
  id: string;
  name: string;
  imageUrl: string;
  mobileImageUrl: string | null;
  tabletImageUrl?: string | null;
  imageMedia?: MediaData | null;
  mobileImageMedia?: MediaData | null;
  tabletImageMedia?: MediaData | null;
  linkUrl: string | null;
  altText: string | null;
  sortOrder: number;
}

export interface HomepageData {
  banners: Banner[];
  featuredProducts: { id: string; slug: string; name: string; shortDescription: string | null; images: { url: string; altText: string | null }[]; price: Money | null; comparePrice: Money | null }[];
  sections: unknown[];
  media: Record<string, any>;
  page: { title: string; metaTitle: string | null; metaDescription: string | null; isHomepage: boolean } | null;
}

export interface MenuItem { label: string; href?: string; url?: string; target?: string; enabled?: boolean; badge?: string; badgeColor?: string; icon?: string; sortOrder?: number; children?: MenuItem[] }
export interface NavMenu { id: string; name: string; location: string; items: MenuItem[]; config?: Record<string, unknown> }
export interface CmsPage { id: string; slug: string; title: string; status: string; publishAt: string | null; isPublished: boolean; isHomepage: boolean; sections: unknown[]; blocks: unknown[]; media: Record<string, any>; metaTitle: string | null; metaDescription: string | null; seoTitle: string | null; seoDescription: string | null; ogImageMediaId: string | null; noindex: boolean; showHeader: boolean; showFooter: boolean; layout: string; version: number; updatedAt: string }
export interface PublicCmsPage extends CmsPage {}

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
}

export interface MembershipSubscription {
  id: string;
  planId: string;
  startDate: string;
  endDate: string | null;
  isActive: boolean;
  autoRenew: boolean;
  createdAt: string;
  planName: string | null;
}

export interface MemberProductPrice {
  productId: string;
  memberPrice: string | null;
  isFreeForMembers: boolean;
  freeForMembersStartDate: string | null;
  freeForMembersEndDate: string | null;
}

export interface CustomerMembership {
  isMember: boolean;
  plan: MembershipPlan | null;
  subscription: MembershipSubscription | null;
  daysRemaining: number | null;
}


export interface CartItem {
  id: string;
  productId: string;
  variantId: string;
  productName: string;
  productSlug: string;
  variantName: string;
  sku: string;
  image: { url: string; altText: string | null } | null;
  quantity: number;
  unitPrice: number;
  comparePrice: number | null;
  priceAtAdd: number;
  priceChanged: boolean;
  lineTotal: number;
  availableQuantity: number;
  unavailable: boolean;
  outOfStock: boolean;
  /** Promotions (absent on older API versions). */
  flashUnitPrice?: number;
  flashDiscount?: number;
  flashSale?: { id: string; name: string } | null;
  bogoDiscount?: number;
  autoDiscount?: number;
  promoDiscount?: number;
  lineTotalAfterPromos?: number;
}

export interface CartBundleLine {
  id: string;
  bundleId: string;
  name: string;
  slug: string;
  quantity: number;
  bundlePrice: number;
  mrpTotal: number;
  priceTotal: number;
  savings: number;
  autoDiscount: number;
  lineTotalAfterPromos: number;
  image: string | null;
  items: { variantId: string; productName: string; variantName: string; quantity: number; unitPrice: number }[];
  unavailable: boolean;
  outOfStock: boolean;
}

export interface AppliedPromotion { type: "FLASH_SALE" | "BOGO" | "BUNDLE" | "AUTO_DISCOUNT"; id: string; name: string; amount: number; detail?: string }
export interface CartPromotions { flashSaleDiscount: number; bogoDiscount: number; bundleSavings: number; autoDiscount: number; couponDiscount: number; totalSavings: number; applied: AppliedPromotion[] }

export interface FlashSale { id: string; name: string; discountType: "PERCENTAGE" | "FIXED_AMOUNT"; discountValue: number; startsAt: string; endsAt: string; wholeCatalogue: boolean; productIds: string[] }

export interface Bundle {
  id: string; name: string; slug: string; description: string | null; bundlePrice: number; mrpTotal: number; savings: number; savingsPercent: number; inStock: boolean;
  items: { id: string; variantId: string; productId: string; productName: string; productSlug: string; variantName: string; sku: string; quantity: number; unitPrice: number; lineMrp: number; image: { url: string; altText?: string | null } | string | null; active: boolean }[];
}

export interface CartSummary {
  id: string | null;
  guestToken: string | null;
  items: CartItem[];
  bundles?: CartBundleLine[];
  itemCount: number;
  subtotal: number;
  discountAmount: number;
  couponDiscount?: number;
  promotions?: CartPromotions;
  total: number;
  appliedCoupon: { code: string; name: string; type: string; freeShipping: boolean } | null;
  couponMessage: string | null;
  hasUnavailableItems: boolean;
  /** Standard delivery under the store's rule before an address is known (null for an empty cart). Paise. */
  delivery?: { chargePaise: number; freeAbovePaise: number | null; amountToFreePaise: number; etaText: string } | null;
}

export interface Address {
  id: string;
  firstName: string;
  lastName: string;
  addressLine1: string;
  addressLine2: string | null;
  city: string;
  state: string;
  pincode: string;
  country: string;
  phone: string;
  isDefault: boolean;
  label: string | null;
}

export interface AddressInput {
  firstName: string;
  lastName: string;
  addressLine1: string;
  addressLine2?: string;
  city: string;
  state: string;
  pincode: string;
  phone: string;
  country?: string;
}

export interface Customer {
  id: string;
  email: string;
  phone: string | null;
  firstName: string;
  lastName: string;
  isEmailVerified: boolean;
  isPhoneVerified: boolean;
  marketingConsent: boolean;
  createdAt: string;
}

export type OrderStatus = "PENDING" | "CONFIRMED" | "PROCESSING" | "SHIPPED" | "DELIVERED" | "CANCELLED" | "REFUNDED" | "PARTIALLY_REFUNDED";
export type PaymentStatus = "PENDING" | "PAID" | "PARTIALLY_PAID" | "FAILED" | "REFUNDED" | "PARTIALLY_REFUNDED";

export interface OrderItem { id?: string; productId?: string; name: string; sku?: string; imageUrl: string | null; quantity: number; price: Money; totalAmount?: Money }

export interface Order {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  paymentMethod?: "PREPAID" | "COD" | "PARTIAL_COD" | "WALLET";
  walletPaise?: number;
  fulfillmentStatus: string;
  subtotal: Money;
  discountAmount: Money;
  shippingAmount: Money;
  taxAmount: Money;
  totalAmount: Money;
  currency: string;
  createdAt: string;
  shippingAddress?: AddressInput;
  billingAddress?: AddressInput;
  items: OrderItem[];
  statusHistory?: { toStatus: OrderStatus; note: string | null; createdAt: string }[];
  payments?: { id: string; status: string; method: string | null; amount: Money }[];
}

export interface TrackedOrder {
  orderNumber: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  fulfillmentStatus: string;
  createdAt: string;
  totalAmount: Money;
  trackingNumber: string | null;
  shippingTo: { city: string | null; state: string | null; pincode: string | null };
  items: OrderItem[];
  statusHistory: { toStatus: OrderStatus; createdAt: string }[];
}

export interface CreatedOrder {
  orderId: string;
  orderNumber: string;
  totalAmount: Money;
  currency: string;
  paymentDetails: { paymentId?: string; status?: string };
}

export interface RazorpayOrder {
  razorpayOrderId: string; amount: number; currency: string; keyId: string;
  /** Multi-gateway fields (absent on older API versions → treated as Razorpay). */
  gateway?: "razorpay" | "cashfree" | "payu" | "ccavenue"; mode?: "sdk" | "redirect"; gatewayOrderId?: string; paymentUrl?: string; checkoutData?: Record<string, string>;
}
export interface GatewayInfo { gateway: "razorpay" | "cashfree" | "payu" | "ccavenue"; mode: "sdk" | "redirect"; publicKey?: string }

export interface WishlistEntry {
  id: string;
  productId: string;
  product: { id: string; slug: string; name: string; shortDescription: string | null; images: { url: string; altText: string | null }[]; startingPrice: Money | null };
}

export type SignupFieldType = "text" | "textarea" | "number" | "email" | "phone" | "select" | "radio" | "checkbox" | "date" | "toggle";
export interface SignupField { id: string; label: string; type: SignupFieldType; required: boolean; placeholder: string; helpText: string; options: string[]; order: number }
export interface SignupSection { id: string; title: string; order: number; fields: SignupField[] }
export interface SignupConfig { schema: SignupSection[]; emailVerifyRequired: boolean; phoneOtpRequired: boolean }
export interface PendingRegistration { status: "PENDING_EMAIL_VERIFICATION" | "PENDING_PHONE_VERIFICATION"; email: string; phone: string; phoneVerificationRequired: boolean }
export interface AuthSession { accessToken: string; user: Customer }
