import { Module } from "@nestjs/common";
import { IntegrationsModule } from "../integrations/integrations.module";
import { CloudinaryService } from "./cloudinary.service";
import { UploadsController } from "./uploads.controller";

@Module({
  imports: [IntegrationsModule],
  controllers: [UploadsController],
  providers: [CloudinaryService],
  exports: [CloudinaryService],
})
export class UploadsModule {}
