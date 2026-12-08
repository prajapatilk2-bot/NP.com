import type { Metadata, Viewport } from "next";
import { Inter, Syne } from "next/font/google";
import { cookies, headers } from "next/headers";
import { Suspense, type ReactNode } from "react";
import { CartDrawer } from "@/components/cart/CartDrawer";
import { Footer } from "@/components/layout/Footer";
import { AnnouncementBar } from "@/components/layout/AnnouncementBar";
import { Header } from "@/components/layout/Header";
import { MobileQuickBar } from "@/components/layout/MobileQuickBar";
import { UtmCapture } from "@/components/layout/UtmCapture";
import { PageViewTracker } from "@/components/layout/PageViewTracker";
import { ConsentBanner } from "@/components/ConsentBanner";
import { ScriptsLoader } from "@/components/analytics/ScriptsLoader";
import { AuthProvider } from "@/context/AuthContext";
import { CartProvider } from "@/context/CartContext";
import { FlashSaleProvider } from "@/context/FlashSaleContext";
import { getActiveFlashSales } from "@/lib/api/promotions";
import { RecoSettingsProvider } from "@/context/RecoSettingsContext";
import { ToastProvider } from "@/context/ToastContext";
import { getCategories } from "@/lib/api/categories";
import { getMenu } from "@/lib/api/cms";
import { WhatsAppWidget } from "@/components/layout/WhatsAppWidget";
import { DEFAULT_PUBLIC_SETTINGS, getPublicSettings } from "@/lib/api/public-settings";
import { brandCss, isHex } from "@/lib/brand";
import { SITE_NAME, SITE_URL } from "@/lib/site";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const syne = Syne({ subsets: ["latin"], weight: ["400", "600", "700", "800"], variable: "--font-syne", display: "swap" });

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getPublicSettings();
  const storeName = settings["store.name"] || SITE_NAME;
  const tagline = settings["store.tagline"] || "Premium Sports Nutrition";
  const description = settings["store.description"] || DEFAULT_PUBLIC_SETTINGS["store.description"];
  const ogImage = settings["brand.og_image_url"];
  const favicon = settings["brand.favicon_url"];
  const card = settings["seo.twitter_card"] === "summary" ? "summary" : "summary_large_image";
  return {
    metadataBase: new URL(SITE_URL),
    title: { default: `${storeName} — ${tagline}`, template: settings["seo.title_template"] || `%s | ${storeName}` },
    description,
    openGraph: {
      type: "website", siteName: storeName, title: storeName, description, url: SITE_URL, locale: settings["seo.og_locale"] || "en_IN",
      ...(ogImage ? { images: [{ url: ogImage }] } : {}),
    },
    twitter: {
      card, title: storeName, description,
      ...(settings["seo.twitter_site"] ? { site: settings["seo.twitter_site"] } : {}),
      ...(ogImage ? { images: [ogImage] } : {}),
    },
    icons: favicon ? { icon: favicon, shortcut: favicon } : undefined,
    robots: { index: true, follow: true },
  };
}

export async function generateViewport(): Promise<Viewport> {
  const settings = await getPublicSettings();
  const p = settings["brand.primary_color"];
  return { width: "device-width", initialScale: 1, themeColor: isHex(p) ? p : "#FF6B00" };
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  const settings = await getPublicSettings();
  const isStaffPreview = (await cookies()).get("np-staff-preview")?.value === "1";

  // Maintenance mode: every storefront page shows the notice (API routes are unaffected). The default is OPEN, so an API outage never takes the shop down.
  if (settings["store.status"] === "MAINTENANCE" && !isStaffPreview) {
    return (
      <html lang="en-IN" className={`${inter.variable} ${syne.variable}`}>
        <body className="flex min-h-screen items-center justify-center bg-zinc-50 p-6 text-center font-sans">
          <div>
            <p className="text-4xl" aria-hidden>🛠️</p>
            <h1 className="mt-4 text-2xl font-bold">Maintenance Mode</h1>
            <p className="mt-2 max-w-md text-zinc-500">{settings["store.maintenance_msg"] || "We'll be back shortly."}</p>
          </div>
        </body>
      </html>
    );
  }

  // Never blocks rendering: if the API is down the menus are simply empty.
  const { data } = await getCategories();
  const categories = data ?? [];
  // CMS menus are optional: any failure/404 just means the built-in defaults render.
  const [hm, fm, mm] = await Promise.all((["header", "footer", "mobile"] as const).map((l) => getMenu(l).then((r) => r.data ?? null).catch(() => null)));
  // Running flash sales (cached 5 min). Optional: failure just means no sale prices.
  const flashSales = (await getActiveFlashSales().then((r) => r.data ?? []).catch(() => []));
  // Per-request CSP nonce set by middleware (x-nonce). Reading headers() makes the layout dynamic — fetch-level caching still applies.
  const nonce = headers().get("x-nonce") ?? undefined;
  const brand = brandCss(settings["brand.primary_color"], settings["brand.accent_color"]);
  const headScripts = settings["analytics.custom_head_scripts"], bodyScripts = settings["analytics.custom_body_end_scripts"];
  const waNumber = settings["social.whatsapp_number"] || settings["store.whatsapp_number"];
  return (
    <html lang="en-IN" className={`${inter.variable} ${syne.variable}`}>
      <head>
        {brand && <style nonce={nonce} dangerouslySetInnerHTML={{ __html: brand }} />}
        {/* Admin-authored snippets (Settings → Analytics). Same nonce as the other scripts so the CSP allows them. */}
        {headScripts && <script nonce={nonce} dangerouslySetInnerHTML={{ __html: headScripts }} />}
      </head>
      <body>
        <ToastProvider>
          <FlashSaleProvider sales={flashSales}>
          <AuthProvider>
            <CartProvider>
            <RecoSettingsProvider>
              <AnnouncementBar menu={hm} />
              <Header settings={settings} categories={categories} menu={hm} mobileMenu={mm} />
              <main id="main">{children}</main>
              <Footer settings={settings} categories={categories} menu={fm} />
              <MobileQuickBar menu={mm} />
              <CartDrawer />
              <PageViewTracker />
              <UtmCapture />
            </RecoSettingsProvider>
            </CartProvider>
          </AuthProvider>
          </FlashSaleProvider>
        </ToastProvider>
        {settings["social.show_whatsapp_widget"] === "true" && !!waNumber && <WhatsAppWidget number={waNumber} />}
        <Suspense fallback={null}>
          <ScriptsLoader nonce={nonce} ga4Id={settings["analytics.ga4_id"]} gtmId={settings["analytics.gtm_id"]} fbPixelId={settings["analytics.facebook_pixel_id"]} hotjarId={settings["analytics.hotjar_id"]} clarityId={settings["analytics.clarity_id"]} />
        </Suspense>
        {bodyScripts && <script nonce={nonce} dangerouslySetInnerHTML={{ __html: bodyScripts }} />}
        <ConsentBanner />
      </body>
    </html>
  );
}
