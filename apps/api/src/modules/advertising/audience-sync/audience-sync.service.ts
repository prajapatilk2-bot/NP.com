import { Injectable, Logger, NotFoundException } from "@nestjs/common";
import { AdPlatform, PrismaClient } from "@nutropact/database";
import { createHash } from "node:crypto";
import { paginated, skipTake, type PaginationDto } from "../../../common/dto/pagination.dto";

export interface HashedMember { emailHash: string; phoneHash: string | null }
const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");
const CHUNK = 1000;

@Injectable()
export class AudienceSyncService {
  private readonly logger = new Logger(AudienceSyncService.name);
  constructor(private readonly prisma: PrismaClient) {}

  /**
   * SHA-256 of the lowercased, trimmed email; phone is reduced to digits first (country code kept) so the same number
   * always hashes the same. Raw emails and phone numbers are never part of the returned list.
   */
  async buildHashedAudience(customerIds: string[], opts: { requireWhatsappConsent?: boolean } = {}): Promise<HashedMember[]> {
    const out: HashedMember[] = [];
    for (let i = 0; i < customerIds.length; i += CHUNK) {
      const rows = await this.prisma.customer.findMany({
        where: { id: { in: customerIds.slice(i, i + CHUNK) }, isActive: true, marketingConsent: true, ...(opts.requireWhatsappConsent ? { whatsappConsent: true } : {}) },
        select: { email: true, phone: true },
      });
      for (const r of rows) {
        const digits = r.phone?.replace(/\D/g, "") ?? "";
        out.push({ emailHash: sha256(r.email.trim().toLowerCase()), phoneHash: digits ? sha256(digits) : null });
      }
    }
    return out;
  }

  /**
   * Builds the hashed audience for a segment and records the attempt. Only customers with marketing consent are included
   * (WhatsApp also needs WhatsApp consent). TODO(Step 9): push the hashed list to the platform; for now it is only counted.
   * Never throws: failures end up in the sync log.
   */
  async syncSegmentToPlatform(segmentId: string, platform: AdPlatform): Promise<{ syncLogId: string | null; status: "success" | "failed" | "not_found"; memberCount: number; skippedNoConsent: number }> {
    let logId: string | null = null;
    try {
      const segment = await this.prisma.customerSegment.findFirst({ where: { id: segmentId, deletedAt: null }, select: { id: true } });
      if (!segment) return { syncLogId: null, status: "not_found", memberCount: 0, skippedNoConsent: 0 };
      logId = (await this.prisma.audienceSyncLog.create({ data: { segmentId, platform, status: "pending" } })).id;

      const members = await this.prisma.customerSegmentMembership.findMany({ where: { segmentId, isActive: true }, select: { customerId: true } });
      const hashed = await this.buildHashedAudience(members.map((m) => m.customerId), { requireWhatsappConsent: platform === AdPlatform.WHATSAPP });
      this.logger.log(`audience sync segment=${segmentId} platform=${platform}: ${hashed.length}/${members.length} members hashed`);
      await this.prisma.audienceSyncLog.update({ where: { id: logId }, data: { status: "success", memberCount: hashed.length, completedAt: new Date() } });
      return { syncLogId: logId, status: "success", memberCount: hashed.length, skippedNoConsent: members.length - hashed.length };
    } catch (e) {
      this.logger.error(`audience sync failed: ${(e as Error).message}`);
      if (logId) await this.prisma.audienceSyncLog.update({ where: { id: logId }, data: { status: "failed", errorMessage: (e as Error).message.slice(0, 500), completedAt: new Date() } }).catch(() => undefined);
      return { syncLogId: logId, status: "failed", memberCount: 0, skippedNoConsent: 0 };
    }
  }

  async logs(segmentId: string, q: PaginationDto) {
    if (!(await this.prisma.customerSegment.count({ where: { id: segmentId, deletedAt: null } }))) throw new NotFoundException("Segment not found");
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.audienceSyncLog.findMany({ where: { segmentId }, ...skipTake(q), orderBy: { startedAt: "desc" } }),
      this.prisma.audienceSyncLog.count({ where: { segmentId } }),
    ]);
    return paginated(rows, total, q);
  }
}
