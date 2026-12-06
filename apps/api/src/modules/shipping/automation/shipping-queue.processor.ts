import { Process, Processor } from "@nestjs/bull";
import { Logger } from "@nestjs/common";
import { PrismaClient } from "@nutropact/database";
import type { Job } from "bull";
import type { TrackingUpdate } from "../providers/shipping-provider.interface";
import { Q_AUTOMATION, Q_COD, Q_NDR, Q_TRACKING } from "../shipping.constants";
import { AutomationJob, NdrJob, ShippingAutomationService } from "./shipping-automation.service";

/** Job handlers never throw: a failure is logged (and staff alerted inside the service) so one bad order can't wedge a queue. */
const safely = async (log: Logger, what: string, fn: () => Promise<unknown>) => {
  try { await fn(); } catch (e) { log.error(`${what} failed: ${(e as Error).message}`); }
};

@Processor(Q_AUTOMATION)
export class ShippingPipelineProcessor {
  private readonly log = new Logger("ShippingPipeline");
  constructor(private readonly svc: ShippingAutomationService, private readonly prisma: PrismaClient) {}

  @Process({ concurrency: 3 })
  run(job: Job<AutomationJob>) {
    return safely(this.log, `stage ${job.data.stage} (order ${job.data.orderId})`, async () => {
      try { await this.svc.runStage(job.data); }
      catch (e) { await this.svc.alertStaff(`Shipping automation error at ${job.data.stage} for order ${job.data.orderId}: ${(e as Error).message.slice(0, 200)}`); throw e; }
    });
  }
}

@Processor(Q_COD)
export class CodConfirmationProcessor {
  private readonly log = new Logger("CodConfirmation");
  constructor(private readonly svc: ShippingAutomationService) {}

  @Process({ concurrency: 2 })
  run(job: Job<{ orderId: string; stage: "COD_REMINDER" | "COD_EXPIRE" }>) {
    return safely(this.log, `${job.data.stage} ${job.data.orderId}`, () => (job.data.stage === "COD_REMINDER" ? this.svc.codReminder(job.data.orderId) : this.svc.codExpire(job.data.orderId)));
  }
}

@Processor(Q_TRACKING)
export class TrackingProcessor {
  private readonly log = new Logger("ShippingTracking");
  constructor(private readonly svc: ShippingAutomationService, private readonly prisma: PrismaClient) {}

  @Process({ concurrency: 1 })
  run(job: Job<{ kind: "poll" } | { kind: "webhook"; awb: string; update: TrackingUpdate }>) {
    return safely(this.log, `tracking ${job.data.kind}`, async () => {
      if (job.data.kind === "poll") return this.svc.pollTracking();
      const s = await this.prisma.shipment.findFirst({ where: { awb: job.data.awb }, select: { id: true } });
      if (!s) return this.log.warn("webhook for unknown AWB ignored");
      return this.svc.applyTracking(s.id, [job.data.update]);
    });
  }
}

@Processor(Q_NDR)
export class NdrProcessor {
  private readonly log = new Logger("ShippingNdr");
  constructor(private readonly svc: ShippingAutomationService) {}

  @Process({ concurrency: 2 })
  run(job: Job<NdrJob>) { return safely(this.log, `NDR ${job.data.stage} ${job.data.ndrId}`, () => this.svc.ndrStage(job.data)); }
}
