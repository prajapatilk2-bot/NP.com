import { Injectable } from "@nestjs/common";
import { httpRequest } from "../../../common/providers/outbound";
import { WhatsAppConfigService } from "../whatsapp-config.service";
import { type IWhatsAppProvider, type SendMessageOpts } from "./whatsapp-provider.interface";

/** Meta WhatsApp Cloud API (direct) — the original implementation, unchanged, behind the provider interface. */
@Injectable()
export class MetaWhatsAppProvider implements IWhatsAppProvider {
  readonly id = "meta" as const;
  constructor(private readonly config: WhatsAppConfigService) {}

  isConfigured() { return this.config.isConfigured(); }

  async sendMessage(to: string, templateName: string, params: string[], opts: SendMessageOpts = {}) {
    const v = await this.config.all();
    const body = {
      messaging_product: "whatsapp", to, type: "template",
      template: { name: templateName, language: { code: opts.language ?? "en_US" }, ...(params.length ? { components: [{ type: "body", parameters: params.map((text) => ({ type: "text", text })) }] } : {}) },
    };
    const { json } = await httpRequest(`https://graph.facebook.com/v18.0/${encodeURIComponent(v["whatsapp.phone_number_id"])}/messages`, { json: body, headers: { Authorization: `Bearer ${v["whatsapp.access_token"]}` } });
    return { messageId: (json as { messages?: { id?: string }[] } | null)?.messages?.[0]?.id };
  }

  async sendText(to: string, text: string) {
    const v = await this.config.all();
    await httpRequest(`https://graph.facebook.com/v18.0/${encodeURIComponent(v["whatsapp.phone_number_id"])}/messages`, { json: { messaging_product: "whatsapp", to, type: "text", text: { body: text.slice(0, 1000) } }, headers: { Authorization: `Bearer ${v["whatsapp.access_token"]}` } });
  }
}
