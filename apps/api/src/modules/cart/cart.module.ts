import { AutomationModule } from "../automation/automation.module";
import { Module } from "@nestjs/common";
import { CouponsModule } from "../coupons/coupons.module";
import { InventoryModule } from "../inventory/inventory.module";
import { PromotionsModule } from "../promotions/promotions.module";
import { CartController } from "./cart.controller";
import { CartService } from "./cart.service";
import { PricingService } from "../checkout/pricing.service";

@Module({ imports: [InventoryModule, CouponsModule, AutomationModule, PromotionsModule], controllers: [CartController], providers: [CartService, PricingService], exports: [CartService] })
export class CartModule {}
