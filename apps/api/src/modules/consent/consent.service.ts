import { Injectable, Logger } from "@nestjs/common";
import { ConsentType, PrismaClient } from "@nutropact/database";

export interface ConsentInput { analytics?: boolean; marketingEmail?: boolean; whatsappMarketing?: boolean }
export interface ConsentWho { customerId?: string; anonymousId?: string; ipAddress?: string; userAgent?: string }

/**
 * Append-only consent ledger. The *latest* ConsentRecord per (customer, type) is the current state — that is what WhatsApp
 * sending checks. Customer.marketingConsent / whatsappConsent are denormalised mirrors for admin lists, never the source of truth.
 */
@Injectable()
export class ConsentService {
  private readonly logger = new Logger(ConsentService.name);
  constructor(private readonly prisma: PrismaClient) {}

  /** True only when the customer's latest WHATSAPP_MARKETING record is a grant. No record = no consent. */
  async hasWhatsAppConsent(customerId: string): Promise<boolean> {
    const latest = await this.prisma.consentRecord.findFirst({ where: { customerId, type: ConsentType.WHATSAPP_MARKETING }, orderBy: { createdAt: "desc" }, select: { granted: true } });
    return latest?.granted === true;
  }

  /**
   * Records the supplied choices. The cookie banner ("banner" source) can never grant or revoke WhatsApp marketing — that opt-in is
   * separate and explicit (checkout / profile) — so whatsappMarketing is ignored for banner posts.
   */
  async record(input: ConsentInput, who: ConsentWho, source: string): Promise<number> {
    const entries: [ConsentType, boolean][] = [];
    if (input.analytics !== undefined) entries.push([ConsentType.ANALYTICS, input.analytics]);
    if (input.marketingEmail !== undefined) entries.push([ConsentType.MARKETING_EMAIL, input.marketingEmail]);
    if (input.whatsappMarketing !== undefined && source !== "banner") entries.push([ConsentType.WHATSAPP_MARKETING, input.whatsappMarketing]);
    let written = 0;
    for (const [type, granted] of entries) {
      const identity = who.customerId ? { customerId: who.customerId } : who.anonymousId ? { anonymousId: who.anonymousId } : null;
      if (identity) {
        const last = await this.prisma.consentRecord.findFirst({ where: { ...identity, type }, orderBy: { createdAt: "desc" }, select: { granted: true } });
        if (last?.granted === granted) continue; // unchanged: don't pad the ledger
      }
      await this.prisma.consentRecord.create({
        data: { customerId: who.customerId ?? null, anonymousId: who.anonymousId ?? null, type, granted, ipAddress: who.ipAddress?.slice(0, 64) ?? null, userAgent: who.userAgent?.slice(0, 300) ?? null, source },
      });
      written++;
      if (who.customerId && type === ConsentType.WHATSAPP_MARKETING) await this.prisma.customer.update({ where: { id: who.customerId }, data: { whatsappConsent: granted } });
      if (who.customerId && type === ConsentType.MARKETING_EMAIL) await this.prisma.customer.update({ where: { id: who.customerId }, data: { marketingConsent: granted } });
    }
    return written;
  }

  async status(customerId: string) {
    return { whatsappMarketing: await this.hasWhatsAppConsent(customerId) };
  }
}
