import { Process, Processor } from "@nestjs/bull";
import { Logger } from "@nestjs/common";
import { AdPlatform, IntegrationEventStatus, PrismaClient } from "@nutropact/database";
import type { Job } from "bull";
import { GoogleService } from "../google/google.service";
import { INTEGRATION_QUEUE, MAX_ATTEMPTS, RETRY_DELAYS_MS } from "../integrations.constants";
import { scrub } from "../integrations.util";
import { MetaService } from "../meta/meta.service";
import { PinterestService } from "../pinterest/pinterest.service";
import { TikTokService } from "../tiktok/tiktok.service";
import { IntegrationEventQueueService, type IntegrationJob } from "./integration-event-queue.service";

/**
 * Sends queued events. Retry policy is ours (not Bull's): a failure bumps `attempts`, marks the row RETRYING and re-queues with
 * 1 min / 5 min / 15 min delays; at MAX_ATTEMPTS the row is DEAD. Nothing here throws, so Bull never double-handles a job.
 */
@Processor(INTEGRATION_QUEUE)
export class IntegrationEventProcessor {
  private readonly logger = new Logger(IntegrationEventProcessor.name);

  constructor(
    private readonly prisma: PrismaClient, private readonly queue: IntegrationEventQueueService,
    private readonly meta: MetaService, private readonly google: GoogleService, private readonly tiktok: TikTokService, private readonly pinterest: PinterestService,
  ) {}

  @Process({ concurrency: 3 })
  async handle(job: Job<IntegrationJob>): Promise<void> {
    const { logId, platform, payload } = job.data;
    const log = await this.prisma.integrationEventLog.findUnique({ where: { id: logId }, select: { status: true, attempts: true } });
    if (!log || log.status === IntegrationEventStatus.SENT) return;
    const attempts = log.attempts + 1;
    try {
      if (platform === AdPlatform.META) await this.meta.deliver(payload);
      else if (platform === AdPlatform.GOOGLE) await this.google.deliver(payload);
      else if (platform === AdPlatform.TIKTOK) await this.tiktok.deliver(payload);
      else if (platform === AdPlatform.PINTEREST) await this.pinterest.deliver(payload);
      else throw new Error(`unsupported platform ${platform}`);
      await this.prisma.integrationEventLog.update({ where: { id: logId }, data: { status: IntegrationEventStatus.SENT, attempts, sentAt: new Date(), errorMessage: null } });
    } catch (e) {
      const message = scrub((e as Error).message);
      if (attempts >= MAX_ATTEMPTS) {
        this.logger.warn(`${platform}/${job.data.eventName} dead after ${attempts} attempts: ${message}`);
        await this.prisma.integrationEventLog.update({ where: { id: logId }, data: { status: IntegrationEventStatus.DEAD, attempts, errorMessage: message } }).catch(() => undefined);
        return;
      }
      await this.prisma.integrationEventLog.update({ where: { id: logId }, data: { status: IntegrationEventStatus.RETRYING, attempts, errorMessage: message } }).catch(() => undefined);
      try {
        await this.queue.push(job.data, RETRY_DELAYS_MS[Math.min(attempts - 1, RETRY_DELAYS_MS.length - 1)] ?? 60_000);
      } catch { /* push() marked the row DEAD */ }
    }
  }
}
