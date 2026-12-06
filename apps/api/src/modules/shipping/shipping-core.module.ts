import { BullModule } from "@nestjs/bull";
import { Module } from "@nestjs/common";
import { Q_AUTOMATION, Q_COD, Q_NDR, Q_TRACKING } from "./shipping.constants";
import { ShippingSettingsService } from "./shipping-settings.service";

/** Queues + settings reader, importable by Orders/Payments without pulling in the whole shipping module (avoids circular imports). */
@Module({
  imports: [BullModule.registerQueue({ name: Q_AUTOMATION }, { name: Q_COD }, { name: Q_TRACKING }, { name: Q_NDR })],
  providers: [ShippingSettingsService],
  exports: [BullModule, ShippingSettingsService],
})
export class ShippingCoreModule {}
