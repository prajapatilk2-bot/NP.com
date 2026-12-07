import { Injectable } from "@nestjs/common";
import { httpRequest } from "../../../common/providers/outbound";
import { ProviderSettingsService } from "../../../common/providers/provider-settings.service";
import { type ISmsProvider, SmsUnsupportedError, indianMobile } from "../sms.types";

/** MSG91 over HTTPS (v5 OTP + Flow APIs). DLT-compliant: transactional messages go through an approved Flow/template id. */
@Injectable()
export class Msg91Provider implements ISmsProvider {
  readonly id = "msg91" as const;
  constructor(private readonly cfg: ProviderSettingsService) {}

  async isConfigured() { return !!(await this.cfg.get("sms.msg91_auth_key")); }

  private async post(url: string, body: Record<string, unknown>) {
    const authkey = await this.cfg.get("sms.msg91_auth_key");
    const r = await httpRequest(url, { json: body, headers: { authkey } });
    const j = r.json as { type?: string; message?: string } | null;
    if (j?.type === "error") throw new Error(`MSG91 rejected the request: ${String(j.message ?? "error").slice(0, 120)}`);
  }

  sendOtp = async (to: string, otp: string) => this.post("https://control.msg91.com/api/v5/otp", { template_id: await this.cfg.get("sms.msg91_otp_template_id"), mobile: `91${indianMobile(to)}`, otp });

  sendTransactional = async (to: string, templateId: string, variables: Record<string, string>) =>
    this.post("https://control.msg91.com/api/v5/flow/", { flow_id: templateId, sender: await this.cfg.get("sms.msg91_sender_id"), mobiles: `91${indianMobile(to)}`, ...variables });

  async sendRaw(): Promise<void> { throw new SmsUnsupportedError("MSG91 sends only DLT-approved templates; use a transactional template"); }
}
