import { BadRequestException, Injectable } from "@nestjs/common";
import { httpRequest } from "../../../common/providers/outbound";
import { ProviderSettingsService } from "../../../common/providers/provider-settings.service";
import { type IWhatsAppProvider, nationalNumber } from "./whatsapp-provider.interface";

/** Only *.wati.io instances (guards the admin-supplied endpoint against SSRF). Accepts "live-mt-server.wati.io/12345" with or without https://. */
export function watiBase(endpoint: string): string {
  const m = /^(?:https?:\/\/)?([a-z0-9-]+(?:\.[a-z0-9-]+)*\.wati\.io)(\/[A-Za-z0-9_\-./]*)?$/i.exec(endpoint.trim());
  if (!m) throw new BadRequestException("Wati endpoint must be a *.wati.io address");
  return `https://${m[1]}${(m[2] ?? "").replace(/\/+$/, "")}`;
}

@Injectable()
export class WatiProvider implements IWhatsAppProvider {
  readonly id = "wati" as const;
  constructor(private readonly cfg: ProviderSettingsService) {}

  async isConfigured() { const v = await this.cfg.getMany(["whatsapp.wati_api_token", "whatsapp.wati_endpoint"] as const); return !!v["whatsapp.wati_api_token"] && !!v["whatsapp.wati_endpoint"]; }

  private async ctx() {
    const v = await this.cfg.getMany(["whatsapp.wati_api_token", "whatsapp.wati_endpoint"] as const);
    return { base: watiBase(v["whatsapp.wati_endpoint"]), headers: { Authorization: `Bearer ${v["whatsapp.wati_api_token"]}` } };
  }

  async sendMessage(to: string, templateName: string, variables: string[]) {
    const { base, headers } = await this.ctx();
    const r = await httpRequest(`${base}/api/v1/sendTemplateMessage`, {
      query: { whatsappNumber: `91${nationalNumber(to)}` }, headers,
      json: { template_name: templateName, broadcast_name: `NutroPact_${templateName}`, parameters: variables.map((value, i) => ({ name: `var${i + 1}`, value })) },
    });
    const j = r.json as { result?: boolean; info?: string; id?: string } | null;
    if (j && j.result === false) throw new Error(`Wati rejected the message: ${String(j.info ?? "error").slice(0, 120)}`);
    return { messageId: j?.id };
  }

  async sendText(to: string, text: string) {
    const { base, headers } = await this.ctx();
    await httpRequest(`${base}/api/v1/sendSessionMessage/91${nationalNumber(to)}`, { query: { messageText: text.slice(0, 1000) }, headers, method: "POST" });
  }
}
