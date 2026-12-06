import { BullModule } from "@nestjs/bull";
import { Module } from "@nestjs/common";
import { IntegrationEventProcessor } from "./event-queue/integration-event.processor";
import { IntegrationEventQueueService } from "./event-queue/integration-event-queue.service";
import { GoogleService } from "./google/google.service";
import { HashedAudienceService } from "./hashed-audience.service";
import { IntegrationConfigService } from "./integration-config.service";
import { IntegrationsController } from "./integrations.controller";
import { INTEGRATION_QUEUE } from "./integrations.constants";
import { IntegrationsService } from "./integrations.service";
import { MetaService } from "./meta/meta.service";
import { PinterestService } from "./pinterest/pinterest.service";
import { TikTokService } from "./tiktok/tiktok.service";

@Module({
  imports: [BullModule.registerQueue({ name: INTEGRATION_QUEUE })],
  controllers: [IntegrationsController],
  providers: [IntegrationConfigService, HashedAudienceService, IntegrationEventQueueService, IntegrationEventProcessor, MetaService, GoogleService, TikTokService, PinterestService, IntegrationsService],
  exports: [IntegrationsService, IntegrationConfigService, HashedAudienceService, MetaService, GoogleService, TikTokService, PinterestService],
})
export class IntegrationsModule {}
