import path from "node:path";
import { fileURLToPath } from "node:url";
import nextEnv from "@next/env";

// Load the monorepo-root .env (Next only reads the app directory by default). App-level .env files still win.
nextEnv.loadEnvConfig(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.."));
// Next 14 does not read next.config.ts (that arrives in Next 15); the admin port (3002) is set in the dev/start scripts.
/** @type {import('next').NextConfig} */
const securityHeaders = [
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains; preload" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Cross-Origin-Resource-Policy", value: "cross-origin" },
  { key: "X-DNS-Prefetch-Control", value: "off" },
];

const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  experimental: { serverActions: { bodySizeLimit: "2mb" } },
  // Product/banner images are arbitrary admin-entered URLs, so previews use plain <img>, not next/image.
  // Coupons moved under the Promotions section.
  async redirects() {
    return [{ source: "/coupons", destination: "/promotions/coupons", permanent: true }, { source: "/coupons/:path*", destination: "/promotions/coupons/:path*", permanent: true }];
  },
  async headers() {
    return [{ source: "/(.*)", headers: securityHeaders }];
  },
};
export default nextConfig;
