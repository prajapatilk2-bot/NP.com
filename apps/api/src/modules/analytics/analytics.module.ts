import { BullModule } from "@nestjs/bull";
import { IntegrationsModule } from "../integrations/integrations.module";
import { Module } from "@nestjs/common";
import { ANALYTICS_FAILED_QUEUE, ANALYTICS_QUEUE, ROAS_QUEUE } from "./analytics.constants";
import { AdminAnalyticsController, AdminCustomer360Controller, AnalyticsController, StaffPreviewController } from "./analytics.controller";
import { AnalyticsReportsService } from "./analytics-reports.service";
import { Customer360Service } from "./customer360.service";
import { IdentityService } from "./identity.service";
import { AnalyticsWorker } from "./analytics.processor";
import { AnalyticsService } from "./analytics.service";
import { RoasController } from "./roas.controller";
import { RoasReportsService } from "./roas-reports.service";
import { AlertCheckerService } from "./alert-checker.service";
import { WhatsAppModule } from "../whatsapp/whatsapp.module";
import { RoasPipelineService, RoasProcessor, RoasSchedulerService } from "./roas-scheduler.service";
import { MetricsComputeService } from "./metrics-compute.service";
import { AdSpendSyncService } from "./spend-sync/ad-spend-sync.service";
import { GoogleSpendSyncService } from "./spend-sync/google-spend-sync.service";
import { MetaSpendSyncService } from "./spend-sync/meta-spend-sync.service";
import { PinterestSpendSyncService } from "./spend-sync/pinterest-spend-sync.service";
import { SpendCurrencyService } from "./spend-sync/spend-sync.util";
import { TiktokSpendSyncService } from "./spend-sync/tiktok-spend-sync.service";

@Module({
  imports: [IntegrationsModule, WhatsAppModule, BullModule.registerQueue({ name: ANALYTICS_QUEUE }, { name: ANALYTICS_FAILED_QUEUE }, { name: ROAS_QUEUE })],
  controllers: [AnalyticsController, AdminAnalyticsController, AdminCustomer360Controller, RoasController, StaffPreviewController],
  providers: [AnalyticsService, AnalyticsWorker, IdentityService, AnalyticsReportsService, Customer360Service, SpendCurrencyService, MetaSpendSyncService, GoogleSpendSyncService, TiktokSpendSyncService, PinterestSpendSyncService, AdSpendSyncService, MetricsComputeService, AlertCheckerService, RoasReportsService, RoasPipelineService, RoasSchedulerService, RoasProcessor],
  exports: [AnalyticsService, IdentityService],
})
export class AnalyticsModule {}
