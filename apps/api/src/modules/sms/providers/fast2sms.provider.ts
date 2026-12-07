import { Injectable } from "@nestjs/common";
import { httpRequest } from "../../../common/providers/outbound";
import { ProviderSettingsService } from "../../../common/providers/provider-settings.service";
import { type ISmsProvider, indianMobile } from "../sms.types";

/** Fast2SMS bulkV2 (GET). OTP route for OTPs, DLT route for order notifications. */
@Injectable()
export class Fast2SmsProvider implements ISmsProvider {
  readonly id = "fast2sms" as const;
  constructor(private readonly cfg: ProviderSettingsService) {}

  async isConfigured() { return !!(await this.cfg.get("sms.fast2sms_api_key")); }

  private async get(query: Record<string, string>) {
    const authorization = await this.cfg.get("sms.fast2sms_api_key");
    const r = await httpRequest("https://www.fast2sms.com/dev/bulkV2", { method: "GET", query: { authorization, ...query } });
    const j = r.json as { return?: boolean; message?: unknown } | null;
    if (j && j.return === false) throw new Error(`Fast2SMS rejected the request: ${String(Array.isArray(j.message) ? j.message[0] : j.message).slice(0, 120)}`);
  }

  sendOtp = async (to: string, otp: string) => this.get({ route: "otp", variables_values: otp, flash: "0", numbers: indianMobile(to) });

  /** Variables are joined by "|" in VAR order (VAR1, VAR2 …). */
  sendTransactional = async (to: string, templateId: string, variables: Record<string, string>) => {
    const ordered = Object.keys(variables).sort((a, b) => Number(a.replace(/\D/g, "")) - Number(b.replace(/\D/g, ""))).map((k) => variables[k]);
    return this.get({ route: "dlt", sender_id: await this.cfg.get("sms.fast2sms_sender_id"), message: templateId, variables_values: ordered.join("|"), numbers: indianMobile(to) });
  };

  sendRaw = async (to: string, message: string) => this.get({ route: "q", message, numbers: indianMobile(to) });
}
