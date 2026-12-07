import { BadRequestException } from "@nestjs/common";
import { Prisma } from "@nutropact/database";

export type PromoStatus = "active" | "upcoming" | "ended" | "inactive";
export const PROMO_STATUSES: PromoStatus[] = ["active", "upcoming", "ended", "inactive"];

/** Display status (also computed by the admin UI the same way). */
export function promoStatus(p: { isActive: boolean; startsAt: Date | null; endsAt: Date | null }, now = new Date()): PromoStatus {
  if (!p.isActive) return "inactive";
  if (p.startsAt && p.startsAt > now) return "upcoming";
  if (p.endsAt && p.endsAt < now) return "ended";
  return "active";
}

/** Prisma `where` fragment matching `promoStatus`. `nullableDates=false` for tables whose startsAt/endsAt are required (flash sales). */
export function statusWhere(status: PromoStatus | undefined, now = new Date(), nullableDates = true): Prisma.BogoWhereInput {
  const open = (field: "startsAt" | "endsAt", cmp: "lte" | "gte"): Prisma.BogoWhereInput =>
    nullableDates ? { OR: [{ [field]: null }, { [field]: { [cmp]: now } }] } : { [field]: { [cmp]: now } };
  switch (status) {
    case "inactive": return { isActive: false };
    case "upcoming": return { isActive: true, startsAt: { gt: now } };
    case "ended": return { isActive: true, endsAt: { lt: now } };
    case "active": return { isActive: true, AND: [open("startsAt", "lte"), open("endsAt", "gte")] };
    default: return {};
  }
}

export const assertWindow = (startsAt?: Date | null, endsAt?: Date | null) => {
  if (startsAt && endsAt && endsAt <= startsAt) throw new BadRequestException("endsAt must be after startsAt");
};
