import { Injectable, Logger } from "@nestjs/common";
import { PrismaClient } from "@nutropact/database";
import { CacheService, customer360Key } from "../../common/cache/cache.service";
import { toJson } from "../../common/utils/json.util";

export type LinkMethod = "login" | "register" | "checkout";

/**
 * Anonymous → customer identity linking. Linking only happens right after an authenticated action
 * (login / register / placing an order as a signed-in customer), which is the identity proof.
 * One anonymous ID maps to ONE customer: a second customer on the same browser never takes over the link.
 */
@Injectable()
export class IdentityService {
  private readonly logger = new Logger(IdentityService.name);

  constructor(private readonly prisma: PrismaClient, private readonly cache: CacheService) {}

  /** Fire-and-forget wrapper for request handlers: never throws, never awaited by callers. */
  linkInBackground(anonymousId: string | undefined, customerId: string, method: LinkMethod, sessionId?: string): void {
    if (!anonymousId) return;
    void this.linkAnonymousToCustomer(anonymousId, customerId, method, sessionId);
  }

  async linkAnonymousToCustomer(anonymousId: string, customerId: string, method: LinkMethod, sessionId?: string): Promise<"linked" | "exists" | "conflict" | "error"> {
    try {
      if (!anonymousId || anonymousId.length > 64) return "error";
      const other = await this.prisma.identityLink.findFirst({ where: { anonymousId, customerId: { not: customerId } }, select: { customerId: true } });
      if (other) {
        this.logger.warn(`identity link skipped: anonymousId already linked to another customer`);
        await this.audit("IDENTITY_LINK_CONFLICT", customerId, { anonymousId, method, existingCustomerId: other.customerId });
        return "conflict";
      }
      const existing = await this.prisma.identityLink.findUnique({ where: { anonymousId_customerId: { anonymousId, customerId } }, select: { id: true } });
      if (!existing) {
        await this.prisma.identityLink.upsert({
          where: { anonymousId_customerId: { anonymousId, customerId } },
          create: { anonymousId, customerId, linkMethod: method, sessionId: sessionId ?? null },
          update: {},
        });
      }
      // Back-fill history. Only data collected WITH analytics consent is attached to the account,
      // and rows already attributed to someone are never overwritten.
      const [sessions, events] = await Promise.all([
        this.prisma.visitorSession.updateMany({ where: { anonymousId, customerId: null, consentGiven: true }, data: { customerId } }),
        this.prisma.visitorEvent.updateMany({ where: { anonymousId, customerId: null, consentGiven: true }, data: { customerId } }),
      ]);
      if (!existing) await this.audit("IDENTITY_LINK", customerId, { anonymousId, method, sessionsLinked: sessions.count, eventsLinked: events.count });
      await this.cache.del(customer360Key(customerId));
      return existing ? "exists" : "linked";
    } catch (e) {
      this.logger.error(`identity link failed: ${(e as Error).message}`);
      return "error";
    }
  }

  private audit(action: string, customerId: string, after: Record<string, unknown>) {
    return this.prisma.auditLog.create({ data: { action, entity: "Customer", entityId: customerId, after: toJson(after) } }).catch((e: Error) => this.logger.error(`audit write failed: ${e.message}`));
  }

  /** Admin lookup for one anonymous ID. */
  async lookup(anonymousId: string) {
    const [link, sessionAgg, eventCount] = await Promise.all([
      this.prisma.identityLink.findFirst({ where: { anonymousId }, orderBy: { linkedAt: "asc" } }),
      this.prisma.visitorSession.aggregate({ where: { anonymousId }, _count: { _all: true }, _min: { startedAt: true }, _max: { lastSeenAt: true } }),
      this.prisma.visitorEvent.count({ where: { anonymousId } }),
    ]);
    return {
      anonymousId,
      linkedCustomerId: link?.customerId ?? null,
      linkedAt: link?.linkedAt ?? null,
      linkMethod: link?.linkMethod ?? null,
      sessionCount: sessionAgg._count._all,
      eventCount,
      firstSeen: sessionAgg._min.startedAt,
      lastSeen: sessionAgg._max.lastSeenAt,
    };
  }
}

