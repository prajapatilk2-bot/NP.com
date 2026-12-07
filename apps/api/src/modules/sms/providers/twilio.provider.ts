import { Injectable } from "@nestjs/common";
import { httpRequest } from "../../../common/providers/outbound";
import { ProviderSettingsService } from "../../../common/providers/provider-settings.service";
import { type ISmsProvider, SmsUnsupportedError, indianMobile } from "../sms.types";

/** Twilio Programmable SMS (REST). No DLT templates → suitable for OTPs / international numbers only, NOT Indian transactional SMS. */
@Injectable()
export class TwilioProvider implements ISmsProvider {
  readonly id = "twilio" as const;
  constructor(private readonly cfg: ProviderSettingsService) {}

  async isConfigured() {
    const v = await this.cfg.getMany(["sms.twilio_account_sid", "sms.twilio_auth_token", "sms.twilio_phone_number"] as const);
    return !!v["sms.twilio_account_sid"] && !!v["sms.twilio_auth_token"] && !!v["sms.twilio_phone_number"];
  }

  sendRaw = async (to: string, message: string) => {
    const v = await this.cfg.getMany(["sms.twilio_account_sid", "sms.twilio_auth_token", "sms.twilio_phone_number"] as const);
    const sid = v["sms.twilio_account_sid"];
    await httpRequest(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
      form: { Body: message, From: v["sms.twilio_phone_number"], To: `+91${indianMobile(to)}` },
      headers: { Authorization: `Basic ${Buffer.from(`${sid}:${v["sms.twilio_auth_token"]}`).toString("base64")}` },
    });
  };

  sendOtp = (to: string, otp: string) => this.sendRaw(to, `Your NutroPact OTP is ${otp}`);

  async sendTransactional(): Promise<void> { throw new SmsUnsupportedError("Twilio does not support DLT templates (required by TRAI for Indian transactional SMS)"); }
}
