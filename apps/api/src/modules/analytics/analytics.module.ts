import { BullModule } from "@nestjs/bull";
import { Module } from "@nestjs/common";
import { ANALYTICS_FAILED_QUEUE, ANALYTICS_QUEUE } from "./analytics.constants";
import { AdminAnalyticsController, AnalyticsController } from "./analytics.controller";
import { AnalyticsWorker } from "./analytics.processor";
import { AnalyticsService } from "./analytics.service";

@Module({
  imports: [BullModule.registerQueue({ name: ANALYTICS_QUEUE }, { name: ANALYTICS_FAILED_QUEUE })],
  controllers: [AnalyticsController, AdminAnalyticsController],
  providers: [AnalyticsService, AnalyticsWorker],
  exports: [AnalyticsService],
})
export class AnalyticsModule {}
