import { Process, Processor } from "@nestjs/bull";
import { Logger } from "@nestjs/common";
import type { Job } from "bull";
import type { CartCheckJob, EnrollJob, StepJob } from "./automation.constants";
import { EnrollmentService } from "./enrollment.service";
import { ExecutionService } from "./execution.service";
import { TriggerService } from "./trigger.service";

@Processor("workflow-enrollment")
export class EnrollmentProcessor {
  private readonly logger = new Logger(EnrollmentProcessor.name);
  constructor(private readonly enrollment: EnrollmentService, private readonly triggers: TriggerService) {}

  @Process({ name: "enroll", concurrency: 5 })
  async enroll(job: Job<EnrollJob>): Promise<void> {
    try { await this.enrollment.process(job.data); } catch (e) { this.logger.warn(`enrollment failed: ${(e as Error).message}`); }
  }

  @Process({ name: "check-cart", concurrency: 5 })
  async checkCart(job: Job<CartCheckJob>): Promise<void> {
    try { await this.triggers.checkCart(job.data); } catch (e) { this.logger.warn(`cart check failed: ${(e as Error).message}`); }
  }
}

@Processor("workflow-step")
export class StepProcessor {
  constructor(private readonly execution: ExecutionService) {}

  @Process({ concurrency: 5 })
  async step(job: Job<StepJob>): Promise<void> { await this.execution.run(job.data.enrollmentId, job.data.stepOrder); }
}
