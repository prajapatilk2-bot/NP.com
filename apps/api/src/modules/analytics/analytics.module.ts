import { BullModule } from "@nestjs/bull";
import { IntegrationsModule } from "../integrations/integrations.module";
import { Module } from "@nestjs/common";
import { ANALYTICS_FAILED_QUEUE, ANALYTICS_QUEUE } from "./analytics.constants";
import { AdminAnalyticsController, AdminCustomer360Controller, AnalyticsController } from "./analytics.controller";
import { AnalyticsReportsService } from "./analytics-reports.service";
import { Customer360Service } from "./customer360.service";
import { IdentityService } from "./identity.service";
import { AnalyticsWorker } from "./analytics.processor";
import { AnalyticsService } from "./analytics.service";

@Module({
  imports: [IntegrationsModule, BullModule.registerQueue({ name: ANALYTICS_QUEUE }, { name: ANALYTICS_FAILED_QUEUE })],
  controllers: [AnalyticsController, AdminAnalyticsController, AdminCustomer360Controller],
  providers: [AnalyticsService, AnalyticsWorker, IdentityService, AnalyticsReportsService, Customer360Service],
  exports: [AnalyticsService, IdentityService],
})
export class AnalyticsModule {}
