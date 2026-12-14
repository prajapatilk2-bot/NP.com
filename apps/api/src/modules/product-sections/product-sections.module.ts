import { Module } from "@nestjs/common";
import { AdminProductSectionsController, AdminSectionTemplatesController, ProductSectionsPublicController } from "./product-sections.controller";
import { ProductSectionsService } from "./product-sections.service";

@Module({
  controllers: [ProductSectionsPublicController, AdminProductSectionsController, AdminSectionTemplatesController],
  providers: [ProductSectionsService],
  exports: [ProductSectionsService],
})
export class ProductSectionsModule {}
