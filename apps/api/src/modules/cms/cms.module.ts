import { Module } from "@nestjs/common";
import { AdminCmsController, AdminCmsTemplatesController, CmsController, PublicPagesController } from "./cms.controller";
import { CmsService } from "./cms.service";

@Module({ controllers: [CmsController, AdminCmsController, PublicPagesController, AdminCmsTemplatesController], providers: [CmsService], exports: [CmsService] })
export class CmsModule {}
