import { Module } from "@nestjs/common";
import { BullModule } from "@nestjs/bull";
import { MediaController } from "./media.controller";
import { MediaService } from "./media.service";
import { MediaProcessor } from "./media.processor";
import { UploadsModule } from "../uploads/uploads.module";

@Module({
  imports: [
    BullModule.registerQueue({ name: "media-processing" }),
    UploadsModule,
  ],
  controllers: [MediaController],
  providers: [MediaService, MediaProcessor],
  exports: [MediaService],
})
export class MediaModule {}
