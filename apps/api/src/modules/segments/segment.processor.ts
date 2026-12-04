import { OnQueueFailed, Process, Processor } from "@nestjs/bull";
import { Logger } from "@nestjs/common";
import type { Job } from "bull";
import { SEGMENT_QUEUE, SegmentEvaluationService, type SegmentJob } from "./segment-evaluation.service";

/** One customer per job, 5 at a time. */
@Processor(SEGMENT_QUEUE)
export class SegmentWorker {
  private readonly logger = new Logger(SegmentWorker.name);
  constructor(private readonly evaluation: SegmentEvaluationService) {}

  @Process({ concurrency: 5 })
  async handle(job: Job<SegmentJob>) {
    await this.evaluation.processCustomer(job.data);
  }

  @OnQueueFailed()
  async onFailed(job: Job<SegmentJob>, err: Error) {
    this.logger.warn(`segment job ${job.id} failed (attempt ${job.attemptsMade}/${job.opts.attempts ?? 1}): ${err.message}`);
    if (job.attemptsMade < (job.opts.attempts ?? 1)) return; // will retry
    await this.evaluation.recordFailure(job.data).catch((e: Error) => this.logger.error(`could not record segment failure: ${e.message}`));
  }
}
