import { InjectQueue } from "@nestjs/bull";
import { Injectable, Logger } from "@nestjs/common";
import { AdPlatform, IntegrationEventStatus, Prisma, PrismaClient } from "@nutropact/database";
import type { Queue } from "bull";
import { toJson } from "../../../common/utils/json.util";
import { INTEGRATION_QUEUE } from "../integrations.constants";
import { scrub } from "../integrations.util";

export interface IntegrationJob { logId: string; platform: AdPlatform; eventName: string; payload: unknown }

/** Creates the audit row and queues the send. Nothing here can throw into the caller (orders, analytics). */
@Injectable()
export class IntegrationEventQueueService {
  private readonly logger = new Logger(IntegrationEventQueueService.name);
  private lastLogged = 0;

  constructor(private readonly prisma: PrismaClient, @InjectQueue(INTEGRATION_QUEUE) readonly queue: Queue<IntegrationJob>) {
    this.queue.on("error", (e: Error) => {
      if (Date.now() - this.lastLogged < 30_000) return;
      this.lastLogged = Date.now();
      this.logger.warn(`integration queue error (suppressed for 30s): ${e.message}`);
    });
  }

  /**
   * One log row per (platform, eventName, eventId): the same event is never queued twice (idempotent for retried webhooks and
   * analytics jobs). Returns the log id, or null when it was a duplicate or could not be recorded.
   */
  async enqueue(platform: AdPlatform, eventName: string, eventId: string, payload: unknown): Promise<string | null> {
    try {
      if (await this.prisma.integrationEventLog.findFirst({ where: { platform, eventName, eventId }, select: { id: true } })) return null;
      const log = await this.prisma.integrationEventLog.create({ data: { platform, eventName, eventId, payload: toJson(payload) } });
      await this.push({ logId: log.id, platform, eventName, payload });
      return log.id;
    } catch (e) {
      this.logger.warn(`could not enqueue ${platform}/${eventName}: ${(e as Error).message}`);
      return null;
    }
  }

  /** Adds the job; if Redis is down the row becomes DEAD so an admin can retry it later instead of it staying PENDING forever. */
  async push(job: IntegrationJob, delayMs = 0): Promise<void> {
    try {
      const status = (this.queue.client as { status?: string } | undefined)?.status;
      if (status && status !== "ready") throw new Error(`queue not ready (${status})`);
      await this.queue.add(job, { delay: delayMs, removeOnComplete: true, removeOnFail: true });
    } catch (e) {
      await this.prisma.integrationEventLog.update({ where: { id: job.logId }, data: { status: IntegrationEventStatus.DEAD, errorMessage: scrub(`not queued: ${(e as Error).message}`) } }).catch(() => undefined);
      throw e;
    }
  }

  /** Admin "Retry" on a DEAD event: reset and queue again. */
  async retry(logId: string): Promise<boolean> {
    const log = await this.prisma.integrationEventLog.findUnique({ where: { id: logId } });
    if (!log || log.status !== IntegrationEventStatus.DEAD) return false;
    await this.prisma.integrationEventLog.update({ where: { id: logId }, data: { status: IntegrationEventStatus.PENDING, attempts: 0, errorMessage: null } });
    try {
      await this.push({ logId, platform: log.platform, eventName: log.eventName, payload: log.payload as Prisma.JsonValue });
    } catch { /* push() already marked it DEAD with the reason */ }
    return true;
  }
}
