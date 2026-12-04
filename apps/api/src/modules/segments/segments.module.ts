import { BullModule } from "@nestjs/bull";
import { Module } from "@nestjs/common";
import { SegmentWorker } from "./segment.processor";
import { SEGMENT_QUEUE, SegmentEvaluationService } from "./segment-evaluation.service";
import { AdminSegmentsController } from "./segments.controller";
import { SegmentsService } from "./segments.service";

@Module({
  imports: [BullModule.registerQueue({ name: SEGMENT_QUEUE })],
  controllers: [AdminSegmentsController],
  providers: [SegmentsService, SegmentEvaluationService, SegmentWorker],
  exports: [SegmentEvaluationService],
})
export class SegmentsModule {}
