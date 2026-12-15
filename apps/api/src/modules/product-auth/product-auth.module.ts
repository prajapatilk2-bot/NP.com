import { Module } from "@nestjs/common";
import { AdminProductAuthController, PublicProductAuthController } from "./product-auth.controller";
import { ProductAuthService } from "./product-auth.service";

@Module({
  controllers: [AdminProductAuthController, PublicProductAuthController],
  providers: [ProductAuthService],
  exports: [ProductAuthService],
})
export class ProductAuthModule {}
