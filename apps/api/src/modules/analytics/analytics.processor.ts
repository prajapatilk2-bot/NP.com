import { InjectQueue, OnQueueFailed, Process, Processor } from "@nestjs/bull";
import { Logger } from "@nestjs/common";
import type { Job, Queue } from "bull";
import { ANALYTICS_ATTEMPTS, ANALYTICS_FAILED_QUEUE, ANALYTICS_QUEUE, AnalyticsJobData } from "./analytics.constants";
import { AnalyticsService } from "./analytics.service";

/** Writes queued events to Postgres. 3 attempts with exponential backoff, then dead-letter. */
@Processor(ANALYTICS_QUEUE)
export class AnalyticsWorker {
  private readonly logger = new Logger(AnalyticsWorker.name);

  constructor(
    private readonly analytics: AnalyticsService,
    @InjectQueue(ANALYTICS_FAILED_QUEUE) private readonly failedQueue: Queue,
  ) {}

  @Process({ concurrency: 5 })
  async handle(job: Job<AnalyticsJobData>) {
    await this.analytics.persist(job.data);
  }

  @OnQueueFailed()
  async onFailed(job: Job<AnalyticsJobData>, err: Error) {
    const attempts = job.opts.attempts ?? ANALYTICS_ATTEMPTS;
    this.logger.warn(`analytics job ${job.id} failed (attempt ${job.attemptsMade}/${attempts}): ${err.message}`);
    if (job.attemptsMade < attempts) return; // Bull will retry with backoff
    try {
      await this.failedQueue.add({ original: job.data, error: err.message, failedAt: new Date().toISOString(), attempts: job.attemptsMade }, { removeOnComplete: false });
    } catch (e) {
      this.logger.error(`could not dead-letter analytics job ${job.id}: ${(e as Error).message}`);
    }
  }
}
