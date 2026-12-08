import { Prisma } from "@nutropact/database";
import { metricsOf } from "./metrics-compute.service";

export interface SnapRow { spend: Prisma.Decimal; revenue: Prisma.Decimal; grossProfit: Prisma.Decimal; orders: number; newCustomers: number; iroas: Prisma.Decimal | null }
export interface Aggregate { spend: number; revenue: number; grossProfit: number; orders: number; newCustomers: number; roas: number; roi: number; cpa: number; iroas: number | null; acos: number; mer: number; poas: number }

/**
 * Combines snapshot rows (days and/or platforms) into one set of numbers. Ratios are recomputed from the summed inputs
 * (ratio of sums) — averaging daily ratios would let a ₹10 day outweigh a ₹10,000 day. iROAS is spend-weighted over the rows that have one.
 * `mer` is revenue / spend of exactly these rows: only meaningful when they are all-platform rows.
 */
export function aggregate(rows: SnapRow[]): Aggregate {
  const z = new Prisma.Decimal(0);
  const t = rows.reduce((a, r) => ({ spend: a.spend.add(r.spend), revenue: a.revenue.add(r.revenue), grossProfit: a.grossProfit.add(r.grossProfit), orders: a.orders + r.orders, newCustomers: a.newCustomers + r.newCustomers }), { spend: z, revenue: z, grossProfit: z, orders: 0, newCustomers: 0 });
  const m = metricsOf(t);
  const withI = rows.filter((r) => r.iroas !== null && r.spend.gt(0));
  const iSpend = withI.reduce((s, r) => s.add(r.spend), z);
  const iroas = withI.length && iSpend.gt(0) ? withI.reduce((s, r) => s.add((r.iroas as Prisma.Decimal).mul(r.spend)), z).div(iSpend).toNumber() : null;
  return {
    spend: t.spend.toNumber(), revenue: t.revenue.toNumber(), grossProfit: t.grossProfit.toNumber(), orders: t.orders, newCustomers: t.newCustomers,
    roas: m.roas.toNumber(), roi: m.roi.toNumber(), cpa: m.cpa.toNumber(), acos: m.acos.toNumber(), poas: m.poas.toNumber(),
    iroas, mer: t.spend.isZero() ? 0 : t.revenue.div(t.spend).toNumber(),
  };
}
