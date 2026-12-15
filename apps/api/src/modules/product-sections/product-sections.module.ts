import { Module } from "@nestjs/common";
import { AdminProductSectionsController, AdminSectionTemplatesController, ProductSectionPreviewController, ProductSectionsPublicController } from "./product-sections.controller";
import { ProductSectionsService } from "./product-sections.service";

@Module({
  controllers: [ProductSectionsPublicController, AdminProductSectionsController, AdminSectionTemplatesController, ProductSectionPreviewController],
  providers: [ProductSectionsService],
  exports: [ProductSectionsService],
})
export class ProductSectionsModule {}
