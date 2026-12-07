import { Injectable } from "@nestjs/common";
import { WHATSAPP_PROVIDERS, type WhatsAppProviderId } from "../../../common/providers/provider-keys";
import { ProviderSettingsService } from "../../../common/providers/provider-settings.service";
import { AiSensyProvider } from "./aisensy.provider";
import { InteraktProvider } from "./interakt.provider";
import { MetaWhatsAppProvider } from "./meta.provider";
import { WatiProvider } from "./wati.provider";
import type { IWhatsAppProvider } from "./whatsapp-provider.interface";

/** Active WhatsApp provider from Settings "whatsapp.active_provider" (default "meta"). Switching is instant. */
@Injectable()
export class WhatsAppProviderRegistry {
  private readonly all: Record<WhatsAppProviderId, IWhatsAppProvider>;
  constructor(private readonly cfg: ProviderSettingsService, meta: MetaWhatsAppProvider, aisensy: AiSensyProvider, wati: WatiProvider, interakt: InteraktProvider) {
    this.all = { meta, aisensy, wati, interakt };
  }
  list(): IWhatsAppProvider[] { return WHATSAPP_PROVIDERS.map((id) => this.all[id]); }
  get(id: WhatsAppProviderId): IWhatsAppProvider { return this.all[id]; }
  activeId(): Promise<WhatsAppProviderId> { return this.cfg.selector("whatsapp.active_provider", WHATSAPP_PROVIDERS, "meta"); }
  async active(): Promise<IWhatsAppProvider> { return this.all[await this.activeId()]; }
  async isActiveConfigured(): Promise<boolean> { return (await this.active()).isConfigured(); }
}
