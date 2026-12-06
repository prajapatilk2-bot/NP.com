import { randomUUID } from "node:crypto";
import { json, raw, urlencoded } from "express";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import { containsNullByte } from "./no-null-bytes.decorator";

const MB = 1024 * 1024;
const RAW_WEBHOOKS = /^\/(payments\/webhook|whatsapp\/(webhook|incoming))\/?$/;

/** X-Request-ID: reuse a sane inbound id, else a UUID. Exposed on `req.id`, the response header, and the logs. */
export const requestId: RequestHandler = (req, res, next) => {
  const inbound = req.get("x-request-id");
  const id = inbound && /^[\w.-]{8,64}$/.test(inbound) ? inbound : randomUUID();
  (req as Request & { id?: string }).id = id;
  res.setHeader("X-Request-ID", id);
  next();
};

/** Manual headers that helmet does not set. */
export const extraSecurityHeaders: RequestHandler = (_req, res, next) => {
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=()");
  res.setHeader("X-Content-Type-Options", "nosniff");
  next();
};

/** Prototype-pollution-safe JSON.parse reviver: dangerous keys are dropped before the object reaches any code. */
export const safeReviver = (key: string, value: unknown) => (key === "__proto__" || key === "constructor" || key === "prototype" ? undefined : value);

/** Per-route body size limits. Defaults to 1 MB; specific admin routes get more. Oversize → 413 (via the exception filter). */
export function bodyLimitFor(path: string): number {
  const p = path.replace(/^\/api\/v1/, "");
  if (p === "/admin/blog/import" || p.startsWith("/admin/blog/import/")) return 2 * MB;
  if (p === "/admin/blog" || (p.startsWith("/admin/blog/") && !p.startsWith("/admin/blog/import"))) return 10 * MB;
  if (p === "/admin/sleeping-ads" || p.startsWith("/admin/sleeping-ads/")) return 2 * MB;
  return 1 * MB;
}

/**
 * Body parsers with per-route limits. Preserves `req.rawBody` (needed for webhook signature verification) and
 * uses a prototype-pollution-safe reviver. Replaces Nest's default parsers (create the app with bodyParser:false).
 */
export function bodyParsers(): RequestHandler {
  const cache = new Map<number, { j: RequestHandler; u: RequestHandler }>();
  const get = (limit: number) => {
    let e = cache.get(limit);
    if (!e) {
      e = {
        j: json({ limit, reviver: safeReviver, type: ["application/json", "application/*+json"], verify: (req, _res, buf) => { (req as Request & { rawBody?: Buffer }).rawBody = buf; } }),
        u: urlencoded({ extended: true, limit, parameterLimit: 1000 }),
      };
      cache.set(limit, e);
    }
    return e;
  };
  // Webhooks whose signature covers the raw bytes: NOT parsed here. The handler verifies the HMAC first (timing-safe),
  // and only then JSON.parse()s req.rawBody — so nothing attacker-controlled is parsed before authentication.
  const rawParser = raw({ type: () => true, limit: MB, verify: (req, _res, buf) => { (req as Request & { rawBody?: Buffer }).rawBody = buf; } });
  return (req, res, next) => {
    if (req.method === "POST" && RAW_WEBHOOKS.test(req.path.replace(/^\/api\/v1/, ""))) return rawParser(req, res, next);
    const { j, u } = get(bodyLimitFor(req.path));
    j(req, res, (err?: unknown) => (err ? next(err) : u(req, res, next)));
  };
}

/** HTTP parameter pollution: `?a=1&a=2` → first value wins. NUL bytes anywhere in query/params/body → 400. */
export const sanitizeInput: RequestHandler = (req: Request, res: Response, next: NextFunction) => {
  // Express 5: `req.query` is a getter that re-parses on every access, so the cleaned copy is pinned with defineProperty.
  const q: Record<string, unknown> = { ...(req.query as Record<string, unknown>) };
  for (const k of Object.keys(q)) if (Array.isArray(q[k])) q[k] = (q[k] as unknown[])[0];
  Object.defineProperty(req, "query", { value: q, writable: true, configurable: true, enumerable: true });
  const raw = (() => { try { return decodeURIComponent(req.originalUrl); } catch { return req.originalUrl; } })();
  if (raw.includes("\u0000") || (!Buffer.isBuffer(req.body) && containsNullByte(req.body))) {
    res.status(400).json({ success: false, statusCode: 400, message: "Invalid input: null bytes are not allowed", error: { statusCode: 400, message: "Invalid input: null bytes are not allowed" } });
    return;
  }
  next();
};
