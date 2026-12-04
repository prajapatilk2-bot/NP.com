import { RecommendationsModule } from "../recommendations/recommendations.module";
import { AutomationModule } from "../automation/automation.module";
import { IntegrationsModule } from "../integrations/integrations.module";
import { Module } from "@nestjs/common";
import { AdvertisingModule } from "../advertising/advertising.module";
import { AnalyticsModule } from "../analytics/analytics.module";
import { CartModule } from "../cart/cart.module";
import { CouponsModule } from "../coupons/coupons.module";
import { InventoryModule } from "../inventory/inventory.module";
import { AdminOrdersController, OrdersController } from "./orders.controller";
import { OrdersService } from "./orders.service";

@Module({ imports: [RecommendationsModule, AutomationModule, IntegrationsModule, AdvertisingModule, AnalyticsModule, CartModule, InventoryModule, CouponsModule], controllers: [OrdersController, AdminOrdersController], providers: [OrdersService], exports: [OrdersService] })
export class OrdersModule {}
