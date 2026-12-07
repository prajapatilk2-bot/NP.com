import { Module } from "@nestjs/common";
import { InventoryModule } from "../inventory/inventory.module";
import { AutoDiscountsService } from "./auto-discounts/auto-discounts.service";
import { BogoService } from "./bogo/bogo.service";
import { BundlesService } from "./bundles/bundles.service";
import { FlashSalesService } from "./flash-sales/flash-sales.service";
import { PromotionPricingService } from "./pricing/pricing.service";
import { AdminAutoDiscountsController, AdminBogoController, AdminBundlesController, AdminFlashSalesController, PublicPromotionsController } from "./promotions.controller";

/** Flash sales, BOGO, bundles and auto-discounts (coupons stay in CouponsModule). Cart + order pricing consume `PromotionPricingService`. */
@Module({
  imports: [InventoryModule],
  controllers: [PublicPromotionsController, AdminFlashSalesController, AdminBogoController, AdminBundlesController, AdminAutoDiscountsController],
  providers: [PromotionPricingService, FlashSalesService, BogoService, BundlesService, AutoDiscountsService],
  exports: [PromotionPricingService],
})
export class PromotionsModule {}
