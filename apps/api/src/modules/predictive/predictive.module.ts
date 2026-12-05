import { BullModule } from "@nestjs/bull";
import { Module } from "@nestjs/common";
import { PREDICTIVE_QUEUE } from "./predictive.constants";
import { PredictiveController } from "./predictive.controller";
import { PredictiveService } from "./predictive.service";

@Module({
  imports: [BullModule.registerQueue({ name: PREDICTIVE_QUEUE })],
  controllers: [PredictiveController],
  providers: [PredictiveService],
  exports: [PredictiveService],
})
export class PredictiveModule {}
