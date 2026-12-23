import type { PrismaClient } from "@nutropact/database";
import type { WalletSettings } from "./wallet.config";

/**
 * Who may use NutroPact Cash right now. Off → nobody; EVERYONE → everyone (including guests, who get the "log in" prompt);
 * STAFF → only customer accounts whose email matches an ACTIVE admin/team account (so staff can test live without customers seeing it).
 * Only visibility and spending are gated: money already owed to a customer (refunds of wallet-paid money) is always returned.
 * The returned function memoises per call, so a request/job pays for at most one admin lookup and one customer lookup per customer.
 */
export async function walletAudience(prisma: Pick<PrismaClient, "adminUser" | "customer">, s: Pick<WalletSettings, "enabled" | "config">): Promise<(customerId?: string | null) => Promise<boolean>> {
  if (!s.enabled) return async () => false;
  if (s.config.access.audience === "EVERYONE") return async () => true;
  let staff: Set<string> | null = null;
  const seen = new Map<string, boolean>();
  return async (customerId) => {
    if (!customerId) return false;
    const hit = seen.get(customerId);
    if (hit !== undefined) return hit;
    staff ??= new Set((await prisma.adminUser.findMany({ where: { isActive: true }, select: { email: true } })).map((a) => a.email.trim().toLowerCase()));
    const c = await prisma.customer.findUnique({ where: { id: customerId }, select: { email: true, isActive: true } });
    const ok = !!c && c.isActive && staff.has(c.email.trim().toLowerCase());
    seen.set(customerId, ok);
    return ok;
  };
}
