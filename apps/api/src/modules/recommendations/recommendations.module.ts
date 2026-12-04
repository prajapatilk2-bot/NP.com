import { BullModule } from "@nestjs/bull";
import { Module } from "@nestjs/common";
import { RecommendationsComputer } from "./recommendations.computer";
import { AdminRecommendationsController, CartRecommendationsController, ProductRecommendationsController, RecommendationsController } from "./recommendations.controller";
import { RECO_QUEUE } from "./recommendations.constants";
import { RecommendationsService } from "./recommendations.service";

@Module({
  imports: [BullModule.registerQueue({ name: RECO_QUEUE })],
  controllers: [RecommendationsController, ProductRecommendationsController, CartRecommendationsController, AdminRecommendationsController],
  providers: [RecommendationsService, RecommendationsComputer],
  exports: [RecommendationsService],
})
export class RecommendationsModule {}
