import path from "node:path";
import { fileURLToPath } from "node:url";
import nextEnv from "@next/env";

// Load the monorepo-root .env (Next only reads the app directory by default). App-level .env files still win.
nextEnv.loadEnvConfig(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.."));
// Next 14 does not read next.config.ts (that arrives in Next 15); the admin port (3002) is set in the dev/start scripts.
/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Product/banner images are arbitrary admin-entered URLs, so previews use plain <img>, not next/image.
  async headers() {
    return [{ source: "/:path*", headers: [{ key: "X-Frame-Options", value: "DENY" }, { key: "X-Content-Type-Options", value: "nosniff" }, { key: "Referrer-Policy", value: "same-origin" }] }];
  },
};
export default nextConfig;
