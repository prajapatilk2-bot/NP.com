#!/usr/bin/env node
/**
 * Generates public/llms-full.txt = public/llms.txt + a "## Products" section (top 10 products).
 * Runs as the storefront "prebuild" hook. It must NEVER fail the build: if the API is unreachable a minimal file is written.
 */
const fs = require("fs");
const path = require("path");

const api = (process.env.API_INTERNAL_URL || process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001/api/v1").replace(/\/$/, "");
const site = (process.env.NEXT_PUBLIC_STOREFRONT_URL || "https://www.nutropact.com").replace(/\/$/, "");
const pub = path.join(__dirname, "..", "public");
const inr = (n) => `₹${Number(n).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;

async function main() {
  let base = "# NutroPact\n\n> NutroPact is a premium sports nutrition brand based in India.\n";
  try { base = fs.readFileSync(path.join(pub, "llms.txt"), "utf8").trimEnd() + "\n"; } catch { /* use minimal */ }
  let products = "";
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 8000);
    // TODO: switch to sort=bestSeller once the products API supports it ("featured" is the closest ranking today).
    const res = await fetch(`${api}/products?limit=10&sort=featured`, { signal: ctl.signal });
    clearTimeout(t);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = await res.json();
    const list = Array.isArray(body) ? body : body.data ?? [];
    products = list.slice(0, 10).map((p) => {
      const desc = String(p.shortDescription || p.description || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 160);
      const range = p.minPrice == null ? "" : p.maxPrice != null && Number(p.maxPrice) !== Number(p.minPrice) ? ` (${inr(p.minPrice)} – ${inr(p.maxPrice)})` : ` (${inr(p.minPrice)})`;
      return `- ${p.name}${desc ? `: ${desc}` : ""}${range} — ${site}/products/${p.slug}`;
    }).join("\n");
  } catch (e) {
    console.warn(`[llms-full] API unavailable (${e.message}); writing minimal llms-full.txt`);
  }
  fs.mkdirSync(pub, { recursive: true });
  fs.writeFileSync(path.join(pub, "llms-full.txt"), `${base}\n## Products\n${products || "- See https://www.nutropact.com/products for the full catalogue."}\n`);
  console.log("[llms-full] wrote public/llms-full.txt");
}

main().catch((e) => { console.warn("[llms-full] failed:", e.message); process.exit(0); });
