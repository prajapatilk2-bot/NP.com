import { Global, Injectable, Logger, Module } from "@nestjs/common";
import { PrismaClient } from "@nutropact/database";
import { createTransport } from "nodemailer";

const TTL_MS = 10_000;
const KEYS = ["email.smtp_host", "email.smtp_port", "email.smtp_secure", "email.smtp_username", "email.smtp_password", "email.sender_name", "email.sender_email", "email.reply_to"] as const;
export interface MailResult { ok: boolean; reason?: "not_configured" | "failed"; error?: string }

/**
 * Sends mail through the SMTP account configured in Settings → Email (email.smtp_*; the password is encrypted at rest and decrypted by the
 * Prisma settings extension). Never throws: callers get { ok:false } and decide (a failed verification mail must not 500 a registration).
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private cfg: { at: number; v: Record<string, string> } | null = null;

  constructor(private readonly prisma: PrismaClient) {}

  invalidate() { this.cfg = null; }

  private async config(): Promise<Record<string, string>> {
    if (this.cfg && Date.now() - this.cfg.at < TTL_MS) return this.cfg.v;
    const rows = await this.prisma.settings.findMany({ where: { key: { in: [...KEYS] } }, select: { key: true, value: true } });
    const v = Object.fromEntries(rows.map((r) => [r.key, r.value.trim()]));
    this.cfg = { at: Date.now(), v };
    return v;
  }

  async isConfigured(): Promise<boolean> {
    const c = await this.config();
    return !!c["email.smtp_host"] && !!(c["email.sender_email"] || c["email.smtp_username"]);
  }

  async send(to: string, subject: string, text: string, html?: string): Promise<MailResult> {
    try {
      const c = await this.config();
      const host = c["email.smtp_host"];
      const from = c["email.sender_email"] || c["email.smtp_username"];
      if (!host || !from) return { ok: false, reason: "not_configured" };
      const mode = c["email.smtp_secure"] || "STARTTLS";
      const port = Number(c["email.smtp_port"]) || (mode === "SSL" ? 465 : mode === "NONE" ? 25 : 587);
      const transport = createTransport({
        host, port, secure: mode === "SSL", requireTLS: mode === "STARTTLS", ignoreTLS: mode === "NONE",
        auth: c["email.smtp_username"] ? { user: c["email.smtp_username"], pass: c["email.smtp_password"] ?? "" } : undefined,
        connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 15_000,
      });
      await transport.sendMail({ from: c["email.sender_name"] ? { name: c["email.sender_name"], address: from } : from, to, subject, text, html, ...(c["email.reply_to"] ? { replyTo: c["email.reply_to"] } : {}) });
      return { ok: true };
    } catch (e) {
      this.logger.warn(`email to ${to.replace(/(.).*(@.*)/, "$1***$2")} failed: ${(e as Error).message}`);
      return { ok: false, reason: "failed", error: (e as Error).message };
    }
  }
}

@Global()
@Module({ providers: [MailService], exports: [MailService] })
export class MailModule {}
