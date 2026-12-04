import { Module } from "@nestjs/common";
import { CouponsModule } from "../coupons/coupons.module";
import { InventoryModule } from "../inventory/inventory.module";
import { CartController } from "./cart.controller";
import { CartService } from "./cart.service";

@Module({ imports: [InventoryModule, CouponsModule], controllers: [CartController], providers: [CartService], exports: [CartService] })
export class CartModule {}
