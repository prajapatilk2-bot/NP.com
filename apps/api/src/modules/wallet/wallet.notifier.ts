import { Injectable, Logger } from "@nestjs/common";
import { PrismaClient } from "@nutropact/database";
import { MailService } from "../../common/mail/mail.service";
import { SmsService } from "../sms/sms.service";
import { WhatsAppService } from "../whatsapp/whatsapp.service";

const inr = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
export { inr as walletInr };

/**
 * Wallet notifications through the existing channels: WhatsApp (customers who opted in) or SMS, plus email when SMTP is set up.
 * Fire-and-forget: a notification can never fail or roll back a ledger change.
 */
@Injectable()
export class WalletNotifier {
  private readonly logger = new Logger(WalletNotifier.name);
  constructor(private readonly prisma: PrismaClient, private readonly whatsapp: WhatsAppService, private readonly sms: SmsService, private readonly mail: MailService) {}

  notify(customerId: string, subject: string, text: string) {
    void this.send(customerId, subject, text).catch((e: Error) => this.logger.warn(`wallet notification failed: ${e.message}`));
  }

  private async send(customerId: string, subject: string, text: string) {
    const c = await this.prisma.customer.findUnique({ where: { id: customerId }, select: { email: true, phone: true, firstName: true, whatsappConsent: true } });
    if (!c) return;
    const body = `Hi ${c.firstName}, ${text}`;
    if (c.phone) {
      if (c.whatsappConsent) await this.whatsapp.sendCritical(c.phone, "wallet_update", [], body);
      else await this.sms.sendRaw(c.phone, body);
    }
    if (c.email && (await this.mail.isConfigured())) await this.mail.send(c.email, subject, body);
  }
}
