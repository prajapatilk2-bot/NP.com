import path from "node:path";
import { fileURLToPath } from "node:url";
import nextEnv from "@next/env";

// Load the monorepo-root .env (Next only reads the app directory by default). App-level .env files still win.
nextEnv.loadEnvConfig(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.."));
/** @type {import('next').NextConfig} */
const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001/api/v1";

// Optional allow-list for remote image hosts (comma-separated). If unset, any https host is allowed
// (convenient for dev/CMS-managed URLs) — set NEXT_PUBLIC_IMAGE_HOSTS in production.
const hosts = (process.env.NEXT_PUBLIC_IMAGE_HOSTS ?? "").split(",").map((h) => h.trim()).filter(Boolean);
const remotePatterns = hosts.length
  ? [...new Set([...hosts, "res.cloudinary.com"])].map((hostname) => ({ protocol: "https", hostname })) // admin uploads (logo etc.) are served from Cloudinary
  : [{ protocol: "https", hostname: "**" }];
try {
  const u = new URL(apiUrl);
  remotePatterns.push({ protocol: u.protocol.replace(":", ""), hostname: u.hostname, ...(u.port ? { port: u.port } : {}) });
} catch {}

/** Security headers for every route. (CSP is set per-request in middleware because it carries a nonce.) */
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
  experimental: {
    serverActions: { bodySizeLimit: "2mb" },
  },
  async redirects() {
    return [
      // Legacy /category/:slug → /shop/:slug (308 Permanent)
      { source: "/category/:slug", destination: "/shop/:slug", permanent: true },
    ];
  },
  async headers() {
    return [{ source: "/(.*)", headers: securityHeaders }];
  },
  images: {
    formats: ["image/avif", "image/webp"],
    remotePatterns,
    // Placeholder/CMS images may be SVG; sandboxed per Next's documented mitigation.
    dangerouslyAllowSVG: true,
    contentDispositionType: "attachment",
    contentSecurityPolicy: "default-src 'self'; script-src 'none'; sandbox;"
  }
};

export default nextConfig;
