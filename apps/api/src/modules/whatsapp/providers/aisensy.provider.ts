import { Injectable } from "@nestjs/common";
import { httpRequest } from "../../../common/providers/outbound";
import { aisensyCampaignKey } from "../../../common/providers/provider-keys";
import { ProviderSettingsService } from "../../../common/providers/provider-settings.service";
import { type IWhatsAppProvider, type SendMessageOpts, WhatsAppUnsupportedError, nationalNumber } from "./whatsapp-provider.interface";

/** AiSensy campaign API. It addresses *campaigns*, not templates: map ours via Settings whatsapp.aisensy_<templateName>_campaign (default: the template name). */
@Injectable()
export class AiSensyProvider implements IWhatsAppProvider {
  readonly id = "aisensy" as const;
  constructor(private readonly cfg: ProviderSettingsService) {}

  async isConfigured() { return !!(await this.cfg.get("whatsapp.aisensy_api_key")); }

  async sendMessage(to: string, templateName: string, variables: string[], opts: SendMessageOpts = {}) {
    const apiKey = await this.cfg.get("whatsapp.aisensy_api_key");
    const mapped = opts.name ? await this.cfg.get(aisensyCampaignKey(opts.name)) : "";
    const r = await httpRequest("https://backend.aisensy.com/campaign/t1/api/v2", {
      headers: { "X-AiSensy-Project-API-Pwd": apiKey },
      json: { apiKey, campaignName: mapped || templateName, destination: `91${nationalNumber(to)}`, userName: "NutroPact", templateParams: variables, media: {} },
    });
    return { messageId: (r.json as { id?: string; messageId?: string } | null)?.id ?? (r.json as { messageId?: string } | null)?.messageId };
  }

  async sendText(): Promise<void> { throw new WhatsAppUnsupportedError("AiSensy sends campaign templates only"); }
}
