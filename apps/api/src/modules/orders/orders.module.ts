import { Module } from "@nestjs/common";
import { AnalyticsModule } from "../analytics/analytics.module";
import { CartModule } from "../cart/cart.module";
import { CouponsModule } from "../coupons/coupons.module";
import { InventoryModule } from "../inventory/inventory.module";
import { AdminOrdersController, OrdersController } from "./orders.controller";
import { OrdersService } from "./orders.service";

@Module({ imports: [AnalyticsModule, CartModule, InventoryModule, CouponsModule], controllers: [OrdersController, AdminOrdersController], providers: [OrdersService], exports: [OrdersService] })
export class OrdersModule {}
