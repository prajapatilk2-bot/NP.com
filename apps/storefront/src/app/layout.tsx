import type { Metadata, Viewport } from "next";
import { Inter, Syne } from "next/font/google";
import { headers } from "next/headers";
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
import { SITE_DESCRIPTION, SITE_NAME, SITE_URL } from "@/lib/site";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const syne = Syne({ subsets: ["latin"], weight: ["400", "600", "700", "800"], variable: "--font-syne", display: "swap" });

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: `${SITE_NAME} — Premium Sports Nutrition`, template: `%s | ${SITE_NAME}` },
  description: SITE_DESCRIPTION,
  openGraph: { type: "website", siteName: SITE_NAME, title: SITE_NAME, description: SITE_DESCRIPTION, url: SITE_URL, locale: "en_IN" },
  twitter: { card: "summary_large_image", title: SITE_NAME, description: SITE_DESCRIPTION },
  robots: { index: true, follow: true },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#FF6B00" };

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Never blocks rendering: if the API is down the menus are simply empty.
  const { data } = await getCategories();
  const categories = data ?? [];
  // CMS menus are optional: any failure/404 just means the built-in defaults render.
  const [hm, fm, mm] = await Promise.all((["header", "footer", "mobile"] as const).map((l) => getMenu(l).then((r) => r.data ?? null).catch(() => null)));
  // Running flash sales (cached 5 min). Optional: failure just means no sale prices.
  const flashSales = (await getActiveFlashSales().then((r) => r.data ?? []).catch(() => []));
  // Per-request CSP nonce set by middleware (x-nonce). Reading headers() makes the layout dynamic — fetch-level caching still applies.
  const nonce = headers().get("x-nonce") ?? undefined;
  return (
    <html lang="en-IN" className={`${inter.variable} ${syne.variable}`}>
      <body>
        <ToastProvider>
          <FlashSaleProvider sales={flashSales}>
          <AuthProvider>
            <CartProvider>
            <RecoSettingsProvider>
              <AnnouncementBar menu={hm} />
              <Header categories={categories} menu={hm} mobileMenu={mm} />
              <main id="main">{children}</main>
              <Footer categories={categories} menu={fm} />
              <MobileQuickBar menu={mm} />
              <CartDrawer />
              <PageViewTracker />
              <UtmCapture />
            </RecoSettingsProvider>
            </CartProvider>
          </AuthProvider>
          </FlashSaleProvider>
        </ToastProvider>
        <Suspense fallback={null}><ScriptsLoader nonce={nonce} /></Suspense>
        <ConsentBanner />
      </body>
    </html>
  );
}
