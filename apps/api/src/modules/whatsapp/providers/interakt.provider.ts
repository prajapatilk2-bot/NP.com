import { Injectable } from "@nestjs/common";
import { httpRequest } from "../../../common/providers/outbound";
import { ProviderSettingsService } from "../../../common/providers/provider-settings.service";
import { type IWhatsAppProvider, WhatsAppUnsupportedError, nationalNumber } from "./whatsapp-provider.interface";

@Injectable()
export class InteraktProvider implements IWhatsAppProvider {
  readonly id = "interakt" as const;
  constructor(private readonly cfg: ProviderSettingsService) {}

  async isConfigured() { return !!(await this.cfg.get("whatsapp.interakt_api_key")); }

  async sendMessage(to: string, templateName: string, variables: string[], opts: { name?: string } = {}) {
    const key = await this.cfg.get("whatsapp.interakt_api_key");
    const r = await httpRequest("https://api.interakt.ai/v1/public/message/", {
      headers: { Authorization: `Basic ${Buffer.from(`${key}:`).toString("base64")}` },
      json: { countryCode: "+91", phoneNumber: nationalNumber(to), callbackData: opts.name ?? templateName, type: "Template", template: { name: templateName, languageCode: "en", bodyValues: variables } },
    });
    const j = r.json as { result?: boolean; message?: string; id?: string } | null;
    if (j && j.result === false) throw new Error(`Interakt rejected the message: ${String(j.message ?? "error").slice(0, 120)}`);
    return { messageId: j?.id };
  }

  async sendText(): Promise<void> { throw new WhatsAppUnsupportedError("Interakt sends approved templates only"); }
}
