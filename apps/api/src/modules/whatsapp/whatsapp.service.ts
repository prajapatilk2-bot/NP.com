import { safeReviver } from "../../common/security/request-middleware";
import { timingSafeEqual as timingSafeEqualStr } from "../../common/security/timing-safe";
import { createHmac, timingSafeEqual } from "node:crypto";
import { Injectable, Logger, UnauthorizedException } from "@nestjs/common";
import { MessageStatus, PrismaClient } from "@nutropact/database";
import { toJson } from "../../common/utils/json.util";
import { ConsentService } from "../consent/consent.service";
import { postJson, scrub } from "../integrations/integrations.util";
import { WhatsAppConfigService } from "./whatsapp-config.service";
import { WhatsAppProviderRegistry } from "./providers/whatsapp-provider.registry";

export interface SendResult { success: boolean; skipped?: boolean; messageId?: string; metaMessageId?: string; error?: string }

/** "+91XXXXXXXXXX" or null. Strips non-digits; leading 0 → 91; a bare 10-digit number is Indian; 12 digits starting 91 as-is. */
export function formatWhatsAppPhone(raw?: string | null): string | null {
  let d = (raw ?? "").replace(/\D/g, "");
  if (!d) return null;
  if (d.startsWith("0")) d = "91" + d.replace(/^0+/, "");
  else if (d.length === 10) d = "91" + d;
  if (d.length < 11 || d.length > 15) return null;
  return "+" + d;
}

@Injectable()
export class WhatsAppService {
  private readonly logger = new Logger(WhatsAppService.name);
  constructor(private readonly prisma: PrismaClient, private readonly config: WhatsAppConfigService, private readonly consent: ConsentService, private readonly providers: WhatsAppProviderRegistry) {}

  activeProvider() { return this.providers.activeId(); }

  /** Is the ACTIVE provider (Meta direct / AiSensy / Wati / Interakt) fully configured? */
  isConfigured() { return this.providers.isActiveConfigured(); }

  private inboundHandlers: Array<(phone: string, text: string) => Promise<void>> = [];
  /** Other modules (shipping: COD / NDR replies) subscribe to inbound customer messages without a module dependency. */
  registerInboundHandler(fn: (phone: string, text: string) => Promise<void>) { this.inboundHandlers.push(fn); }

  /**
   * Operational (transactional) message to any phone — order confirmations, shipping updates, staff alerts. Does NOT require marketing
   * consent (it is not marketing). Logged to WhatsAppMessage only when a customerId is known. NEVER throws.
   */
  async sendTransactional(phone: string, templateName: string, params: string[], customerId?: string | null): Promise<SendResult> {
    try {
      if (!(await this.providers.isActiveConfigured())) return { success: false, skipped: true, error: "Not configured" };
      const to = formatWhatsAppPhone(phone);
      if (!to) return { success: false, skipped: true, error: "No valid phone number" };
      const template = await this.prisma.whatsAppTemplate.findUnique({ where: { name: templateName } });
      if (!template || !template.isActive) return { success: false, skipped: true, error: "Template not found or inactive" };
      const msg = customerId ? await this.prisma.whatsAppMessage.create({ data: { customerId, templateId: template.id, phone: to, params: toJson(params), status: MessageStatus.QUEUED } }) : null;
      try {
        const metaId = await this.post(to.slice(1), template, params.slice(0, template.paramCount));
        if (msg) await this.prisma.whatsAppMessage.update({ where: { id: msg.id }, data: { status: MessageStatus.SENT, metaMessageId: metaId ?? null, sentAt: new Date() } });
        return { success: true, messageId: msg?.id, metaMessageId: metaId };
      } catch (e) {
        const error = scrub((e as Error).message);
        if (msg) await this.prisma.whatsAppMessage.update({ where: { id: msg.id }, data: { status: MessageStatus.FAILED, errorMessage: error } });
        return { success: false, messageId: msg?.id, error };
      }
    } catch (e) {
      this.logger.warn(`sendTransactional failed: ${scrub((e as Error).message)}`);
      return { success: false, error: scrub((e as Error).message) };
    }
  }

  /** Sends through the active provider. `template.templateId` is the provider-side template name (Meta name / Wati / Interakt template). */
  private async post(phoneDigits: string, template: { templateId: string; language: string; name?: string }, params: string[]) {
    const provider = await this.providers.active();
    const r = await provider.sendMessage(phoneDigits, template.templateId, params, { language: template.language, name: template.name });
    return r.messageId;
  }

  /**
   * CRITICAL admin security alert. Goes through the active provider first; if that is unconfigured/failing/has no such template it
   * ALWAYS falls back to Meta direct (template, then plain text), so a security alert is never dropped just because a BSP is misconfigured.
   */
  async sendCritical(phone: string, templateName: string, params: string[], fallbackText: string): Promise<{ success: boolean; via?: string; error?: string }> {
    const first = await this.sendTransactional(phone, templateName, params);
    if (first.success) return { success: true, via: (await this.providers.activeId()) };
    const to = formatWhatsAppPhone(phone)?.slice(1);
    const meta = this.providers.get("meta");
    if (to && (await meta.isConfigured())) {
      try {
        const template = await this.prisma.whatsAppTemplate.findUnique({ where: { name: templateName } });
        if (template?.isActive) { await meta.sendMessage(to, template.templateId, params.slice(0, template.paramCount), { language: template.language, name: template.name }); return { success: true, via: "meta" }; }
        await meta.sendText(to, fallbackText);
        return { success: true, via: "meta-text" };
      } catch (e) { this.logger.warn(`critical alert via Meta failed: ${scrub((e as Error).message)}`); }
    }
    // last resort: the active provider's free-text (if it supports it)
    try { const active = await this.providers.active(); if (to && (await active.isConfigured())) { await active.sendText(to, fallbackText); return { success: true, via: active.id }; } } catch { /* unsupported */ }
    return { success: false, error: first.error ?? "No WhatsApp provider could deliver the alert" };
  }

  /**
   * Sends an approved template to a customer. NEVER throws. Requires: configured, phone on file, active WHATSAPP_MARKETING consent
   * (latest ConsentRecord granted) — otherwise it logs and does nothing.
   */
  async sendTemplate(customerId: string, templateName: string, params: string[], opts: { workflowStepLogId?: string } = {}): Promise<SendResult> {
    try {
      if (!(await this.providers.isActiveConfigured())) return { success: false, skipped: true, error: "Not configured" };
      const customer = await this.prisma.customer.findUnique({ where: { id: customerId }, select: { phone: true } });
      const phone = formatWhatsAppPhone(customer?.phone);
      if (!phone) return { success: false, skipped: true, error: "No valid phone number" };
      if (!(await this.consent.hasWhatsAppConsent(customerId))) {
        this.logger.log(`WhatsApp send skipped — no consent (customer ${customerId}, template ${templateName})`);
        return { success: false, skipped: true, error: "No consent" };
      }
      const template = await this.prisma.whatsAppTemplate.findUnique({ where: { name: templateName } });
      if (!template || !template.isActive) return { success: false, skipped: true, error: "Template not found or inactive" };
      const msg = await this.prisma.whatsAppMessage.create({ data: { customerId, templateId: template.id, phone, params: toJson(params), status: MessageStatus.QUEUED, workflowStepLogId: opts.workflowStepLogId ?? null } });
      try {
        const metaId = await this.post(phone.slice(1), template, params);
        await this.prisma.whatsAppMessage.update({ where: { id: msg.id }, data: { status: MessageStatus.SENT, metaMessageId: metaId ?? null, sentAt: new Date() } });
        return { success: true, messageId: msg.id, metaMessageId: metaId };
      } catch (e) {
        const error = scrub((e as Error).message);
        await this.prisma.whatsAppMessage.update({ where: { id: msg.id }, data: { status: MessageStatus.FAILED, errorMessage: error } });
        return { success: false, messageId: msg.id, error };
      }
    } catch (e) {
      this.logger.warn(`sendTemplate failed: ${scrub((e as Error).message)}`);
      return { success: false, error: scrub((e as Error).message) };
    }
  }

  /** Admin test send: ignores consent (the admin is sending to their own number) and is not written to the message log. */
  async sendTest(phone: string, templateName: string): Promise<{ success: boolean; metaMessageId?: string; error?: string }> {
    try {
      if (!(await this.providers.isActiveConfigured())) return { success: false, error: "Not configured" };
      const to = formatWhatsAppPhone(phone);
      if (!to) return { success: false, error: "Invalid phone number" };
      const template = await this.prisma.whatsAppTemplate.findUnique({ where: { name: templateName } });
      if (!template) return { success: false, error: "Template not found" };
      const params = Array.from({ length: template.paramCount }, (_, i) => `Test ${i + 1}`);
      return { success: true, metaMessageId: await this.post(to.slice(1), template, params) };
    } catch (e) {
      return { success: false, error: scrub((e as Error).message) };
    }
  }

  /** Meta signs the raw body with the *app secret* (X-Hub-Signature-256). Without an app secret configured, deliveries are rejected. */
  private async validSignature(rawBody: Buffer | undefined, signature: string | undefined): Promise<boolean> {
    const secret = (await this.config.all())["whatsapp.app_secret"];
    if (!secret || !rawBody || !signature?.startsWith("sha256=")) return false;
    const expected = createHmac("sha256", secret).update(rawBody).digest("hex");
    const got = signature.slice(7);
    return timingSafeEqualStr(got, expected);
  }

  async verifyChallenge(mode?: string, token?: string): Promise<boolean> {
    const expected = (await this.config.all())["whatsapp.webhook_verify_token"];
    return mode === "subscribe" && !!expected && !!token && timingSafeEqualStr(token, expected);
  }

  /** Never throws; the controller always answers 200 so Meta doesn't retry-storm. Returns whether it was processed. */
  /** Verifies the HMAC over the raw bytes FIRST (throws 401), only then parses the JSON. */
  async handleWebhook(rawBody: Buffer | undefined, signature: string | undefined): Promise<boolean> {
    if (!(await this.validSignature(rawBody, signature))) { this.logger.warn("WhatsApp webhook rejected: bad or missing signature"); throw new UnauthorizedException("Invalid webhook signature"); }
    try {
      const body: unknown = JSON.parse((rawBody as Buffer).toString("utf8"), safeReviver);
      type Change = { value?: { statuses?: { id?: string; status?: string; errors?: { title?: string }[] }[]; messages?: { from?: string; type?: string; text?: { body?: string }; button?: { text?: string; payload?: string }; interactive?: { button_reply?: { title?: string; id?: string } } }[] } };
      const changes = ((body as { entry?: { changes?: Change[] }[] })?.entry ?? []).flatMap((e) => e.changes ?? []);
      for (const c of changes) {
        for (const s of c.value?.statuses ?? []) {
          if (!s.id) continue;
          const now = new Date();
          if (s.status === "delivered") await this.prisma.whatsAppMessage.updateMany({ where: { metaMessageId: s.id, status: { in: [MessageStatus.QUEUED, MessageStatus.SENT] } }, data: { status: MessageStatus.DELIVERED, deliveredAt: now } });
          else if (s.status === "read") await this.prisma.whatsAppMessage.updateMany({ where: { metaMessageId: s.id }, data: { status: MessageStatus.READ, readAt: now } });
          else if (s.status === "failed") await this.prisma.whatsAppMessage.updateMany({ where: { metaMessageId: s.id }, data: { status: MessageStatus.FAILED, errorMessage: scrub(s.errors?.[0]?.title ?? "delivery failed") } });
        }
        for (const m of c.value?.messages ?? []) {
          this.logger.log(`WhatsApp inbound ${m.type ?? "message"}`); // sender number deliberately not logged
          const text = m.text?.body ?? m.button?.text ?? m.button?.payload ?? m.interactive?.button_reply?.title ?? m.interactive?.button_reply?.id ?? "";
          if (m.from && text) for (const h of this.inboundHandlers) h(m.from, text).catch((e: Error) => this.logger.warn(`inbound handler failed: ${scrub(e.message)}`));
        }
      }
      return true;
    } catch (e) {
      this.logger.warn(`webhook handling failed: ${scrub((e as Error).message)}`);
      return false;
    }
  }

  async status() {
    const start = new Date(); start.setHours(0, 0, 0, 0);
    const rows = await this.prisma.whatsAppMessage.groupBy({ by: ["status"], where: { createdAt: { gte: start } }, _count: { _all: true } });
    const n = (...s: MessageStatus[]) => rows.filter((r) => s.includes(r.status)).reduce((a, r) => a + r._count._all, 0);
    const sent = n(MessageStatus.SENT, MessageStatus.DELIVERED, MessageStatus.READ);
    const delivered = n(MessageStatus.DELIVERED, MessageStatus.READ);
    return { configured: await this.providers.isActiveConfigured(), provider: await this.providers.activeId(), messagesSentToday: sent, failedToday: n(MessageStatus.FAILED), deliveryRate: sent ? Math.round((delivered / sent) * 1000) / 10 : 0 };
  }
}
