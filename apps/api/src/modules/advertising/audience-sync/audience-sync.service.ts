import { Injectable, Logger, NotFoundException } from "@nestjs/common";
import { AdPlatform, PrismaClient } from "@nutropact/database";
import { paginated, skipTake, type PaginationDto } from "../../../common/dto/pagination.dto";
import { GoogleService } from "../../integrations/google/google.service";
import { HashedAudienceService, type HashedMember } from "../../integrations/hashed-audience.service";
import type { SyncOutcome } from "../../integrations/integrations.types";
import { MetaService } from "../../integrations/meta/meta.service";

export type { HashedMember };
export type SyncResult = { syncLogId: string | null; status: "success" | "failed" | "skipped" | "not_found"; memberCount: number; skippedNoConsent: number; message?: string };

@Injectable()
export class AudienceSyncService {
  private readonly logger = new Logger(AudienceSyncService.name);
  constructor(private readonly prisma: PrismaClient, private readonly hashed: HashedAudienceService, private readonly meta: MetaService, private readonly google: GoogleService) {}

  /** SHA-256 hashes only (see HashedAudienceService). Raw emails and phone numbers are never part of the returned list. */
  buildHashedAudience(customerIds: string[], opts: { requireWhatsappConsent?: boolean } = {}): Promise<HashedMember[]> {
    return this.hashed.build(customerIds, opts);
  }

  /**
   * Pushes a segment's hashed, consented members to the platform and records the attempt:
   *   success  – the platform accepted the data (memberCount = members sent)
   *   failed   – the platform rejected it (errorMessage holds the scrubbed reason)
   *   skipped  – the platform is not configured, not supported for audience sync, or there was nobody to send
   * Never throws.
   */
  async syncSegmentToPlatform(segmentId: string, platform: AdPlatform): Promise<SyncResult> {
    let logId: string | null = null;
    try {
      const segment = await this.prisma.customerSegment.findFirst({ where: { id: segmentId, deletedAt: null }, select: { id: true } });
      if (!segment) return { syncLogId: null, status: "not_found", memberCount: 0, skippedNoConsent: 0 };
      logId = (await this.prisma.audienceSyncLog.create({ data: { segmentId, platform, status: "pending" } })).id;

      let outcome: SyncOutcome;
      if (platform === AdPlatform.META) outcome = await this.meta.syncAudience(segmentId);
      else if (platform === AdPlatform.GOOGLE) outcome = await this.google.syncCustomerMatch(segmentId);
      else {
        this.logger.warn(`audience sync: platform ${platform} is not supported`);
        outcome = { status: "skipped", memberCount: 0, message: `Platform ${platform} is not supported for audience sync` };
      }
      const total = await this.prisma.customerSegmentMembership.count({ where: { segmentId, isActive: true } });
      await this.prisma.audienceSyncLog.update({
        where: { id: logId }, data: { status: outcome.status, memberCount: outcome.memberCount, errorMessage: outcome.message?.slice(0, 500) ?? null, completedAt: new Date() },
      });
      this.logger.log(`audience sync segment=${segmentId} platform=${platform}: ${outcome.status} (${outcome.memberCount}/${total})`);
      return { syncLogId: logId, status: outcome.status, memberCount: outcome.memberCount, skippedNoConsent: outcome.status === "success" ? Math.max(0, total - outcome.memberCount) : 0, message: outcome.message };
    } catch (e) {
      this.logger.error(`audience sync failed: ${(e as Error).message}`);
      if (logId) await this.prisma.audienceSyncLog.update({ where: { id: logId }, data: { status: "failed", errorMessage: (e as Error).message.slice(0, 500), completedAt: new Date() } }).catch(() => undefined);
      return { syncLogId: logId, status: "failed", memberCount: 0, skippedNoConsent: 0, message: (e as Error).message.slice(0, 200) };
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
