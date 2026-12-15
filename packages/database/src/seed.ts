import bcrypt from "bcryptjs";
import { Prisma, PrismaClient, WeightUnit } from "@prisma/client";

const prisma = new PrismaClient();

/**
 * Development seed data. Idempotent: safe to re-run (upserts by unique keys).
 * The default admin credentials are for LOCAL DEVELOPMENT ONLY — override the
 * password with SEED_ADMIN_PASSWORD and change it immediately outside local dev.
 */
const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL ?? "admin@nutropact.com";
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD ?? "Admin@123456";
/**
 * Production bootstrap: SEED_ADMIN_ONLY=true creates ONLY the first super admin (no demo catalogue, coupons or banners).
 * It refuses to run without an explicit SEED_ADMIN_PASSWORD so the well-known dev password can never reach a live database.
 */
const ADMIN_ONLY = process.env.SEED_ADMIN_ONLY === "true";

type VariantSeed = {
  name: string;
  sku: string;
  price: number;
  stock: number;
  weight: number;
  weightUnit: WeightUnit;
  attributes: Prisma.InputJsonValue;
};

type ProductSeed = {
  slug: string;
  name: string;
  shortDescription: string;
  description: string;
  isFeatured: boolean;
  categorySlug: string;
  tags: string[];
  variants: VariantSeed[];
};

const CATEGORIES = [
  { slug: "protein-supplements", name: "Protein Supplements", sortOrder: 1, description: "Whey, isolate and plant proteins for muscle recovery and growth." },
  { slug: "pre-workout", name: "Pre-Workout", sortOrder: 2, description: "Energy and focus formulas to fuel your training." },
  { slug: "vitamins-health", name: "Vitamins & Health", sortOrder: 3, description: "Daily vitamins and wellness essentials." },
];

const PRODUCTS: ProductSeed[] = [
  {
    slug: "nutropact-whey-protein-gold",
    name: "NutroPact Whey Protein Gold",
    shortDescription: "Premium whey protein for lean muscle recovery.",
    description: "<p>NutroPact Whey Protein Gold delivers high-quality whey protein per serving to support muscle recovery and growth.</p>",
    isFeatured: true,
    categorySlug: "protein-supplements",
    tags: ["whey", "protein", "muscle-recovery"],
    variants: [
      { name: "1kg Chocolate", sku: "NP-WPG-1KG-CHOC", price: 2499, stock: 100, weight: 1, weightUnit: "KG", attributes: { size: "1kg", flavor: "Chocolate" } },
      { name: "1kg Vanilla", sku: "NP-WPG-1KG-VAN", price: 2499, stock: 100, weight: 1, weightUnit: "KG", attributes: { size: "1kg", flavor: "Vanilla" } },
    ],
  },
  {
    slug: "nutropact-isolate-pro",
    name: "NutroPact Isolate Pro",
    shortDescription: "Fast-absorbing whey isolate with minimal carbs and fat.",
    description: "<p>NutroPact Isolate Pro is a purified whey isolate for athletes who want maximum protein with minimal carbs and fat.</p>",
    isFeatured: true,
    categorySlug: "protein-supplements",
    tags: ["isolate", "protein", "low-carb"],
    variants: [
      { name: "1kg Chocolate", sku: "NP-ISO-1KG-CHOC", price: 3499, stock: 50, weight: 1, weightUnit: "KG", attributes: { size: "1kg", flavor: "Chocolate" } },
      { name: "2kg Chocolate", sku: "NP-ISO-2KG-CHOC", price: 5999, stock: 50, weight: 2, weightUnit: "KG", attributes: { size: "2kg", flavor: "Chocolate" } },
    ],
  },
  {
    slug: "nutropact-pre-workout-blast",
    name: "NutroPact Pre-Workout Blast",
    shortDescription: "Energy, focus and pump for harder training sessions.",
    description: "<p>NutroPact Pre-Workout Blast is formulated to help you train with more energy and focus.</p>",
    isFeatured: false,
    categorySlug: "pre-workout",
    tags: ["pre-workout", "energy", "focus"],
    variants: [
      { name: "300g Blue Raspberry", sku: "NP-PWB-300G-BRASP", price: 1799, stock: 75, weight: 300, weightUnit: "G", attributes: { size: "300g", flavor: "Blue Raspberry" } },
    ],
  },
  {
    slug: "nutropact-multivitamin-daily",
    name: "NutroPact Multivitamin Daily",
    shortDescription: "Daily multivitamin to cover everyday nutritional gaps.",
    description: "<p>NutroPact Multivitamin Daily supports overall health with essential vitamins and minerals in one tablet.</p>",
    isFeatured: false,
    categorySlug: "vitamins-health",
    tags: ["multivitamin", "daily-health"],
    variants: [
      { name: "60 Tablets", sku: "NP-MVD-60TAB", price: 699, stock: 200, weight: 90, weightUnit: "G", attributes: { count: 60, form: "Tablets" } },
    ],
  },
];

async function seedAdmin() {
  const passwordHash = await bcrypt.hash(ADMIN_PASSWORD, 12);
  await prisma.adminUser.upsert({
    where: { email: ADMIN_EMAIL },
    update: {},
    create: { email: ADMIN_EMAIL, passwordHash, firstName: "Super", lastName: "Admin", role: "SUPER_ADMIN" },
  });
}

async function seedWarehouse() {
  const name = "NutroPact Main Warehouse";
  const existing = await prisma.warehouse.findFirst({ where: { name } });
  if (existing) return existing;
  return prisma.warehouse.create({ data: { name, address: { city: "Mumbai", country: "IN" } } });
}

async function seedCategories() {
  const map = new Map<string, string>();
  for (const c of CATEGORIES) {
    const row = await prisma.productCategory.upsert({
      where: { slug: c.slug },
      update: {},
      create: { ...c, metaTitle: `${c.name} | NutroPact`, metaDescription: c.description },
    });
    map.set(c.slug, row.id);
  }
  return map;
}

async function seedProducts(warehouseId: string, categoryIds: Map<string, string>) {
  for (const p of PRODUCTS) {
    const product = await prisma.product.upsert({
      where: { slug: p.slug },
      update: {},
      create: {
        slug: p.slug,
        name: p.name,
        shortDescription: p.shortDescription,
        description: p.description,
        isFeatured: p.isFeatured,
        tags: p.tags,
        metaTitle: `${p.name} | NutroPact`,
        metaDescription: p.shortDescription,
      },
    });

    const categoryId = categoryIds.get(p.categorySlug);
    if (!categoryId) throw new Error(`Seed error: unknown category ${p.categorySlug}`);
    await prisma.productCategoryMap.upsert({
      where: { productId_categoryId: { productId: product.id, categoryId } },
      update: {},
      create: { productId: product.id, categoryId },
    });

    for (const v of p.variants) {
      const variant = await prisma.productVariant.upsert({
        where: { sku: v.sku },
        update: {},
        create: {
          productId: product.id,
          name: v.name,
          sku: v.sku,
          price: new Prisma.Decimal(v.price),
          weight: new Prisma.Decimal(v.weight),
          weightUnit: v.weightUnit,
          attributes: v.attributes,
        },
      });
      await prisma.inventory.upsert({
        where: { variantId_warehouseId: { variantId: variant.id, warehouseId } },
        update: {},
        create: { variantId: variant.id, warehouseId, quantity: v.stock },
      });
    }
  }
}

async function seedBanners() {
  const banners = [
    { name: "Hero banner", imageUrl: "https://placehold.co/1600x600?text=NutroPact+Hero", mobileImageUrl: "https://placehold.co/800x800?text=NutroPact+Hero", linkUrl: "/products", altText: "Shop NutroPact supplements", sortOrder: 1 },
    { name: "Sale banner", imageUrl: "https://placehold.co/1600x400?text=NutroPact+Sale", mobileImageUrl: "https://placehold.co/800x500?text=NutroPact+Sale", linkUrl: "/offers", altText: "NutroPact offers", sortOrder: 2 },
  ];
  for (const b of banners) {
    const exists = await prisma.banner.findFirst({ where: { name: b.name } });
    if (!exists) await prisma.banner.create({ data: b });
  }
}

async function seedNavigation() {
  const menus = [
    {
      name: "Header", location: "header",
      items: [
        { label: "Shop All", href: "/products" },
        { label: "Protein", href: "/category/protein-supplements" },
        { label: "Pre-Workout", href: "/category/pre-workout" },
        { label: "Vitamins & Health", href: "/category/vitamins-health" },
        { label: "Offers", href: "/offers" },
      ],
    },
    {
      name: "Footer", location: "footer",
      items: [
        { label: "Shop", children: [{ label: "All Products", href: "/products" }, { label: "Offers", href: "/offers" }] },
        { label: "Support", children: [{ label: "Track Order", href: "/track-order" }, { label: "My Account", href: "/account/dashboard" }] },
      ],
    },
    {
      name: "Mobile", location: "mobile",
      items: [
        { label: "Home", href: "/" },
        { label: "Shop All", href: "/products" },
        { label: "Protein", href: "/category/protein-supplements" },
        { label: "Pre-Workout", href: "/category/pre-workout" },
        { label: "Vitamins & Health", href: "/category/vitamins-health" },
        { label: "Track Order", href: "/track-order" },
        { label: "My Account", href: "/account/dashboard" },
      ],
    },
  ];
  for (const m of menus) {
    await prisma.navigationMenu.upsert({ where: { location: m.location }, update: {}, create: m });
  }
}

async function seedCoupons() {
  const coupons = [
    { code: "WELCOME10", name: "Welcome 10% off", type: "PERCENTAGE" as const, value: new Prisma.Decimal(10), minimumOrderAmount: new Prisma.Decimal(999), maximumDiscountAmount: new Prisma.Decimal(200) },
    { code: "FLAT200", name: "Flat ₹200 off", type: "FIXED_AMOUNT" as const, value: new Prisma.Decimal(200), minimumOrderAmount: new Prisma.Decimal(1499) },
  ];
  for (const c of coupons) {
    await prisma.coupon.upsert({ where: { code: c.code }, update: {}, create: { ...c, isActive: true } });
  }
}

const WA_TEMPLATES = [
  { name: "order_confirmation", templateId: "order_confirmation", category: "TRANSACTIONAL", paramCount: 3,
    bodyText: "Hi {{1}}, your order #{{2}} has been confirmed! Total: ₹{{3}}. We'll update you when it ships." },
  { name: "order_shipped", templateId: "order_shipped", category: "TRANSACTIONAL", paramCount: 3,
    bodyText: "Great news {{1}}! Your order #{{2}} has been shipped. Track it here: {{3}}" },
  { name: "abandoned_cart_reminder", templateId: "abandoned_cart_reminder", category: "MARKETING", paramCount: 3,
    bodyText: "Hi {{1}}, you left something behind! Your cart has items worth ₹{{2}}. Complete your order: {{3}}" },
  { name: "win_back_offer", templateId: "win_back_offer", category: "MARKETING", paramCount: 3,
    bodyText: "Hi {{1}}, we miss you! Here's a special offer just for you: {{2}}. Shop now: {{3}}" },
];

type SeedStep = { stepType: "WAIT" | "SEND_WHATSAPP" | "END"; config: Prisma.InputJsonValue };
const wa = (template: string, params: Record<string, string>): SeedStep => ({ stepType: "SEND_WHATSAPP", config: { templateId: template, params } });
const BUILT_IN_WORKFLOWS: Array<{ name: string; description: string; triggerType: "CART_ABANDONED" | "CUSTOMER_REGISTERED" | "ORDER_PLACED" | "MANUAL"; triggerConfig: Prisma.InputJsonValue; goalEventType?: string; steps: SeedStep[] }> = [
  { name: "Abandoned Cart Recovery", description: "Reminds customers who left items in their cart.", triggerType: "CART_ABANDONED", triggerConfig: { delayMinutes: 60 }, goalEventType: "PURCHASE",
    steps: [{ stepType: "WAIT", config: { amount: 1, unit: "hours" } }, wa("abandoned_cart_reminder", { "1": "{{customer.firstName}}", "2": "{{cart.total}}", "3": "{{cart.url}}" }), { stepType: "END", config: {} }] },
  { name: "Welcome New Customer", description: "Greets new customers shortly after registration.", triggerType: "CUSTOMER_REGISTERED", triggerConfig: {},
    steps: [{ stepType: "WAIT", config: { amount: 10, unit: "minutes" } }, wa("order_confirmation", { "1": "{{customer.firstName}}", "2": "{{order.number}}", "3": "{{order.total}}" }), { stepType: "END", config: {} }] },
  { name: "Order Confirmed", description: "Confirms a newly placed order over WhatsApp.", triggerType: "ORDER_PLACED", triggerConfig: {},
    steps: [wa("order_confirmation", { "1": "{{customer.firstName}}", "2": "{{order.number}}", "3": "{{order.total}}" }), { stepType: "END", config: {} }] },
  { name: "Win-Back Campaign", description: "Manually triggered offer for lapsed customers.", triggerType: "MANUAL", triggerConfig: {},
    steps: [wa("win_back_offer", { "1": "{{customer.firstName}}", "2": "{{coupon.code}}", "3": "{{shopUrl}}" }), { stepType: "END", config: {} }] },
];

async function seedAutomation() {
  await prisma.settings.upsert({ where: { key: "general.storefront_url" }, update: {}, create: { key: "general.storefront_url", value: "https://www.nutropact.com" } });
  for (const t of WA_TEMPLATES) {
    await prisma.whatsAppTemplate.upsert({ where: { name: t.name }, update: {}, create: { ...t, language: "en_US", isActive: true } });
  }
  for (const w of BUILT_IN_WORKFLOWS) {
    const exists = await prisma.workflowDefinition.findFirst({ where: { name: w.name, isBuiltIn: true } });
    if (exists) continue;
    await prisma.workflowDefinition.create({
      data: {
        name: w.name, description: w.description, triggerType: w.triggerType, triggerConfig: w.triggerConfig,
        goalEventType: w.goalEventType ?? null, isBuiltIn: true, status: "DRAFT",
        steps: { create: w.steps.map((st, i) => ({ stepType: st.stepType, stepOrder: i, config: st.config })) },
      },
    });
  }
}

const SEO_SETTINGS: Record<string, string> = {
  "seo.site_name": "NutroPact", "seo.site_tagline": "Premium Sports Nutrition",
  "seo.default_meta_description": "Shop premium sports nutrition supplements at NutroPact. Protein powders, pre-workouts, vitamins and more.",
  "seo.og_default_image": "", "seo.twitter_handle": "", "seo.google_verification": "", "seo.bing_verification": "",
  "general.storefront_url": "https://www.nutropact.com", "general.company_name": "NutroPact", "general.company_email": "hello@nutropact.com",
  "general.company_phone": "", "general.company_address": "",
};

async function seedSeo() {
  for (const [key, value] of Object.entries(SEO_SETTINGS)) await prisma.settings.upsert({ where: { key }, update: {}, create: { key, value } });
}

// ── Shipping automation ──
const SHIPPING_SETTINGS: Record<string, string> = {
  "shipping.partial_cod_enabled": "true", "shipping.partial_cod_type": "fixed", "shipping.partial_cod_fixed_amount": "99", "shipping.partial_cod_percentage": "10",
  "shipping.partial_cod_label": "Pay ₹{amount} now, rest on delivery", "shipping.cod_enabled": "true",
  "shipping.pickup_pincode": "", "shipping.default_sla_days": "7", "shipping.staff_whatsapp": "", "shipping.wallet_low_threshold_pct": "20",
};
const SHIPPING_TEMPLATES = [
  // NOTE: cod_confirmation needs interactive quick-reply buttons ("✅ Yes, confirm" / "❌ Cancel order") added in Meta Business Manager's template panel.
  { name: "cod_confirmation", templateId: "cod_confirmation", category: "TRANSACTIONAL", paramCount: 3,
    bodyText: "Hi {{1}}, your order #{{2}} worth ₹{{3}} is placed with Cash on Delivery. Please confirm to proceed with delivery." },
  { name: "order_shipped_tracking", templateId: "order_shipped_tracking", category: "TRANSACTIONAL", paramCount: 4,
    bodyText: "Great news {{1}}! Order #{{2}} is on its way with {{3}}. Track your order: {{4}}" },
  { name: "out_for_delivery", templateId: "out_for_delivery", category: "TRANSACTIONAL", paramCount: 2,
    bodyText: "🚚 Hi {{1}}! Your order #{{2}} is out for delivery today. Please keep your phone nearby." },
  { name: "order_delivered_review", templateId: "order_delivered_review", category: "TRANSACTIONAL", paramCount: 3,
    bodyText: "✅ Hi {{1}}! Order #{{2}} delivered. We'd love your feedback: {{3}}" },
  { name: "ndr_customer", templateId: "ndr_customer", category: "TRANSACTIONAL", paramCount: 3,
    bodyText: "Hi {{1}}, we couldn't deliver order #{{2}} today. Reason: {{3}}. Reply YES to reschedule or NO to return." },
  { name: "low_wallet_alert", templateId: "low_wallet_alert", category: "TRANSACTIONAL", paramCount: 3,
    bodyText: "⚠️ NutroPact Alert: {{1}} wallet low (₹{{2}} remaining). Order #{{3}} on hold. Please recharge to continue shipping." },
  // Generic carriers for notifications that have no dedicated template (reminders, cancellations, RTO, staff alerts).
  // TODO: Meta may reject variable-only bodies — replace these with dedicated approved templates.
  { name: "shipping_update", templateId: "shipping_update", category: "TRANSACTIONAL", paramCount: 2, bodyText: "Hi {{1}}, {{2}}" },
  { name: "staff_alert", templateId: "staff_alert", category: "TRANSACTIONAL", paramCount: 1, bodyText: "⚠️ NutroPact shipping alert: {{1}}" },
];

async function seedShipping() {
  for (const [key, value] of Object.entries(SHIPPING_SETTINGS)) await prisma.settings.upsert({ where: { key }, update: {}, create: { key, value } });
  for (const t of SHIPPING_TEMPLATES) await prisma.whatsAppTemplate.upsert({ where: { name: t.name }, update: {}, create: { ...t, language: "en_US", isActive: true } });
}

async function seedMobile() {
  for (const [key, value] of Object.entries({ "mobile.min_app_version": "1.0.0", "mobile.maintenance_mode": "false" })) await prisma.settings.upsert({ where: { key }, update: {}, create: { key, value } });
}

async function main() {
  if (ADMIN_ONLY) {
    if (!process.env.SEED_ADMIN_PASSWORD || process.env.SEED_ADMIN_PASSWORD.length < 12) throw new Error("SEED_ADMIN_ONLY requires SEED_ADMIN_PASSWORD (min 12 characters)");
    if (!process.env.SEED_ADMIN_EMAIL) throw new Error("SEED_ADMIN_ONLY requires SEED_ADMIN_EMAIL");
    await seedAdmin();
    console.log(`Admin ${ADMIN_EMAIL} created (or already existed). Nothing else was seeded.`);
    return;
  }
  await seedAdmin();
  const warehouse = await seedWarehouse();
  const categoryIds = await seedCategories();
  await seedProducts(warehouse.id, categoryIds);
  await seedBanners();
  await seedNavigation();
  await seedCoupons();
  await seedAutomation();
  await seedSeo();
  await seedMobile();
  await seedShipping();

  // Birthday automation settings
  for (const [key, value] of Object.entries({
    "automation.birthday_enabled": "false",
    "automation.shipping_enabled": "true",
  })) {
    await prisma.settings.upsert({ where: { key }, update: {}, create: { key, value } });
  }

  console.log("Seed complete.");
}

main()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
