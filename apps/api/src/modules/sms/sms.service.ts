import { Injectable, Logger } from "@nestjs/common";
import { PrismaClient } from "@nutropact/database";
import { CacheService } from "../../common/cache/cache.service";
import { SMS_PROVIDERS, type SmsEvent, type SmsProviderId } from "../../common/providers/provider-keys";
import { ProviderSettingsService } from "../../common/providers/provider-settings.service";
import { scrubProvider } from "../../common/providers/outbound";
import { SecurityAuditService } from "../../common/security/security-audit.service";
import { WhatsAppService } from "../whatsapp/whatsapp.service";
import { Fast2SmsProvider } from "./providers/fast2sms.provider";
import { Msg91Provider } from "./providers/msg91.provider";
import { TwilioProvider } from "./providers/twilio.provider";
import { EVENT_VARS, type ISmsProvider } from "./sms.types";

export interface SmsResult { ok: boolean; provider?: string; skipped?: string; error?: string }
export interface OtpResult { ok: boolean; channel: "sms" | "whatsapp" | "none"; fellBack?: boolean; error?: string }

/** SMS abstraction: active provider from Settings "sms.active_provider" (default msg91; "disabled" turns SMS off). Never throws from the high-level methods. */
@Injectable()
export class SmsService {
  private readonly logger = new Logger(SmsService.name);
  private readonly providers: Record<Exclude<SmsProviderId, "disabled">, ISmsProvider>;

  constructor(
    private readonly cfg: ProviderSettingsService, private readonly prisma: PrismaClient, private readonly cache: CacheService,
    private readonly audit: SecurityAuditService, private readonly whatsapp: WhatsAppService,
    msg91: Msg91Provider, fast2sms: Fast2SmsProvider, twilio: TwilioProvider,
  ) { this.providers = { msg91, fast2sms, twilio }; }

  activeId(): Promise<SmsProviderId> { return this.cfg.selector("sms.active_provider", SMS_PROVIDERS, "msg91"); }
  get(id: Exclude<SmsProviderId, "disabled">): ISmsProvider { return this.providers[id]; }
  list(): ISmsProvider[] { return Object.values(this.providers); }

  /** The active provider, or null when disabled / not configured. */
  async active(): Promise<ISmsProvider | null> {
    const id = await this.activeId();
    if (id === "disabled") return null;
    const p = this.providers[id];
    return (await p.isConfigured()) ? p : null;
  }

  /**
   * Phone-login OTP. Uses the SMS provider; if SMS is disabled / not configured / failing it falls back to the WhatsApp OTP flow
   * (template "login_otp") and ALWAYS records the fallback in the SecurityAuditLog — never silent.
   */
  async sendOtp(to: string, otp: string): Promise<OtpResult> {
    const p = await this.active();
    let reason = p ? "" : (await this.activeId()) === "disabled" ? "SMS is disabled" : "SMS provider not configured";
    if (p) {
      try { await p.sendOtp(to, otp); return { ok: true, channel: "sms" }; }
      catch (e) { reason = `SMS send failed: ${scrubProvider((e as Error).message)}`; }
    }
    this.audit.log("SMS_OTP_FALLBACK_WHATSAPP", { severity: "WARN", metadata: { reason } });
    const r = await this.whatsapp.sendTransactional(to, "login_otp", [otp]);
    if (r.success) return { ok: true, channel: "whatsapp", fellBack: true };
    this.audit.log("OTP_DELIVERY_FAILED", { severity: "WARN", metadata: { reason, whatsapp: r.error ?? "failed" } });
    return { ok: false, channel: "none", fellBack: true, error: r.error ?? reason };
  }

  /** Order notification via the provider's DLT template for `event`. `vars` keyed by name (orderId, amount …). `dedupKey` = send once. */
  async sendEvent(event: SmsEvent, to: string, vars: Record<string, string>, dedupKey?: string): Promise<SmsResult> {
    try {
      const p = await this.active();
      if (!p) return { ok: false, skipped: "SMS not enabled/configured" };
      if (p.id === "twilio") return { ok: false, provider: p.id, skipped: "Twilio has no DLT templates (not used for transactional SMS)" };
      const templateId = await this.cfg.get(`sms.${p.id}_tpl_${event}`);
      if (!templateId) { this.logger.warn(`SMS "${event}" skipped: no ${p.id} template id configured`); return { ok: false, provider: p.id, skipped: "No template id configured for this event" }; }
      if (dedupKey && !(await this.cache.setIfAbsent(`sms:${event}:${dedupKey}`, 7 * 24 * 3600))) return { ok: false, provider: p.id, skipped: "Already sent" };
      const variables = Object.fromEntries(EVENT_VARS[event].map((name, i) => [`VAR${i + 1}`, String(vars[name] ?? "")]));
      await p.sendTransactional(to, templateId, variables);
      return { ok: true, provider: p.id };
    } catch (e) {
      const error = scrubProvider((e as Error).message);
      this.logger.warn(`SMS "${event}" failed: ${error}`);
      return { ok: false, error };
    }
  }

  async sendRaw(to: string, message: string): Promise<SmsResult> {
    try {
      const p = await this.active();
      if (!p) return { ok: false, skipped: "SMS not enabled/configured" };
      await p.sendRaw(to, message);
      return { ok: true, provider: p.id };
    } catch (e) { return { ok: false, error: scrubProvider((e as Error).message) }; }
  }

  /** Admin OTP test: the real sendOtp path (incl. the WhatsApp fallback) with a dummy code. */
  async testOtp(to: string): Promise<OtpResult & { provider?: string }> {
    const r = await this.sendOtp(to, "000000");
    return { ...r, provider: await this.activeId() };
  }

  /** Admin "Test SMS": plain text where the provider allows it; MSG91 (templates only) sends its OTP template with a dummy code. */
  async test(to: string): Promise<SmsResult & { note?: string }> {
    const p = await this.active();
    if (!p) return { ok: false, skipped: "SMS not enabled/configured" };
    try {
      if (p.id === "msg91") { await p.sendOtp(to, "000000"); return { ok: true, provider: p.id, note: "MSG91 only sends approved templates: your OTP template was sent with the code 000000." }; }
      await p.sendRaw(to, "NutroPact test message");
      return { ok: true, provider: p.id, ...(p.id === "fast2sms" ? { note: "Quick-route text; DLT filtering by your operator may block it. Use a DLT template for production." } : {}) };
    } catch (e) { return { ok: false, provider: p.id, error: scrubProvider((e as Error).message) }; }
  }
}
