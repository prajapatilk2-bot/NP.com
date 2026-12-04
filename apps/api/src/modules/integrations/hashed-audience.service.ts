import { Injectable } from "@nestjs/common";
import { PrismaClient } from "@nutropact/database";
import { hashPhone, hashPii } from "./integrations.util";

export interface HashedMember { emailHash: string; phoneHash: string | null; phoneE164Hash: string | null }
const CHUNK = 1000;

/**
 * Builds hashed audiences (SHA-256 only). Only active customers who gave marketing consent are included; raw emails and phone
 * numbers never leave this method. Phones are hashed with the country code (Meta: digits, Google/TikTok: E.164).
 */
@Injectable()
export class HashedAudienceService {
  constructor(private readonly prisma: PrismaClient) {}

  async build(customerIds: string[], opts: { requireWhatsappConsent?: boolean } = {}): Promise<HashedMember[]> {
    const out: HashedMember[] = [];
    for (let i = 0; i < customerIds.length; i += CHUNK) {
      const rows = await this.prisma.customer.findMany({
        where: { id: { in: customerIds.slice(i, i + CHUNK) }, isActive: true, marketingConsent: true, ...(opts.requireWhatsappConsent ? { whatsappConsent: true } : {}) },
        select: { email: true, phone: true },
      });
      for (const r of rows) {
        const emailHash = hashPii(r.email);
        if (emailHash) out.push({ emailHash, phoneHash: hashPhone(r.phone) ?? null, phoneE164Hash: hashPhone(r.phone, true) ?? null });
      }
    }
    return out;
  }

  /** Hashed consenting members of a segment, plus the segment's name and its total size (for "skipped – no consent" counts). */
  async forSegment(segmentId: string, opts: { requireWhatsappConsent?: boolean } = {}) {
    const segment = await this.prisma.customerSegment.findFirst({ where: { id: segmentId, deletedAt: null }, select: { id: true, name: true } });
    if (!segment) return null;
    const memberships = await this.prisma.customerSegmentMembership.findMany({ where: { segmentId, isActive: true }, select: { customerId: true } });
    const members = await this.build(memberships.map((m) => m.customerId), opts);
    return { segment, members, total: memberships.length };
  }

  /** Remembers the platform's audience id per segment so later syncs add to the same audience instead of creating a new one. */
  async externalId(platform: string, segmentId: string): Promise<string | null> {
    return (await this.prisma.settings.findUnique({ where: { key: `audience.${platform}.${segmentId}` } }))?.value ?? null;
  }
  async saveExternalId(platform: string, segmentId: string, id: string): Promise<void> {
    const key = `audience.${platform}.${segmentId}`;
    await this.prisma.settings.upsert({ where: { key }, create: { key, value: id }, update: { value: id } });
  }
}
