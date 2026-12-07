import { BullModule } from "@nestjs/bull";
import { Module } from "@nestjs/common";
import { SmsModule } from "../sms/sms.module";
import { WhatsAppModule } from "../whatsapp/whatsapp.module";
import { ENROLLMENT_QUEUE, STEP_QUEUE } from "./automation.constants";
import { AutomationController } from "./automation.controller";
import { EnrollmentProcessor, StepProcessor } from "./automation.processor";
import { EnrollmentService } from "./enrollment.service";
import { ExecutionService } from "./execution.service";
import { TriggerService } from "./trigger.service";
import { WorkflowService } from "./workflow.service";

@Module({
  imports: [BullModule.registerQueue({ name: ENROLLMENT_QUEUE }, { name: STEP_QUEUE }), WhatsAppModule, SmsModule],
  controllers: [AutomationController],
  providers: [WorkflowService, EnrollmentService, ExecutionService, TriggerService, EnrollmentProcessor, StepProcessor],
  exports: [TriggerService],
})
export class AutomationModule {}
