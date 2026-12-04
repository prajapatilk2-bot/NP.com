import { Module } from "@nestjs/common";
import { IntegrationsModule } from "../integrations/integrations.module";
import { SegmentsModule } from "../segments/segments.module";
import { AudienceSyncController } from "./audience-sync/audience-sync.controller";
import { AudienceSyncService } from "./audience-sync/audience-sync.service";
import { AttributionController } from "./attribution/attribution.controller";
import { AttributionService } from "./attribution/attribution.service";
import { CampaignsController } from "./campaigns/campaigns.controller";
import { CampaignsService } from "./campaigns/campaigns.service";
import { CreativeSelectorService } from "./creative-selector/creative-selector.service";
import { CreativesController } from "./creatives/creatives.controller";
import { CreativesService } from "./creatives/creatives.service";

@Module({
  imports: [SegmentsModule, IntegrationsModule],
  controllers: [CreativesController, CampaignsController, AttributionController, AudienceSyncController],
  providers: [CreativesService, CampaignsService, CreativeSelectorService, AttributionService, AudienceSyncService],
  exports: [AttributionService, CreativeSelectorService, AudienceSyncService],
})
export class AdvertisingModule {}
