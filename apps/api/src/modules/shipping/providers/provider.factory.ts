import { Injectable } from "@nestjs/common";
import { PrismaClient, ShippingProviderType } from "@nutropact/database";
import { ShippingSettingsService } from "../shipping-settings.service";
import { CustomProvider } from "./custom.provider";
import { DelhiveryProvider } from "./delhivery.provider";
import { ShiprocketProvider } from "./shiprocket.provider";
import type { IShippingProvider } from "./shipping-provider.interface";

@Injectable()
export class ProviderFactory {
  constructor(private readonly prisma: PrismaClient, private readonly settings: ShippingSettingsService) {}

  private build(id: string, type: ShippingProviderType): IShippingProvider {
    switch (type) {
      case ShippingProviderType.SHIPROCKET: return new ShiprocketProvider(id, this.settings);
      case ShippingProviderType.DELHIVERY: return new DelhiveryProvider(id, this.settings);
      default: return new CustomProvider(id, this.settings);
    }
  }

  /** Throws if the provider does not exist or is not enabled. */
  async getProvider(shippingProviderId: string): Promise<IShippingProvider> {
    const row = await this.prisma.shippingProvider.findUnique({ where: { id: shippingProviderId } });
    if (!row) throw new Error(`Shipping provider ${shippingProviderId} not found`);
    if (!row.isEnabled) throw new Error(`Shipping provider "${row.name}" is not enabled`);
    return this.build(row.id, row.type);
  }

  /** Admin use (test connection before enabling, webhooks for a disabled provider that still has parcels in flight). */
  async getAnyProvider(shippingProviderId: string): Promise<IShippingProvider> {
    const row = await this.prisma.shippingProvider.findUnique({ where: { id: shippingProviderId } });
    if (!row) throw new Error(`Shipping provider ${shippingProviderId} not found`);
    return this.build(row.id, row.type);
  }
}
