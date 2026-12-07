import { Injectable, Logger } from "@nestjs/common";
import { ModuleRef } from "@nestjs/core";
import { Prisma, PrismaClient } from "@nutropact/database";
import { setAuditSink } from "./security-audit.hook";
import { WhatsAppService } from "../../modules/whatsapp/whatsapp.service";

export type SecurityEvent =
  | "LOGIN_SUCCESS" | "LOGIN_FAILED" | "LOGIN_ATTEMPT_LOCKED" | "IP_BLOCKED" | "RATE_LIMIT_HIT"
  | "SETTING_READ" | "SETTING_WRITE" | "2FA_SETUP" | "2FA_DISABLED" | "2FA_FAILED" | "ACCOUNT_LOCKED" | "ACCOUNT_UNLOCKED"
  | "ADMIN_ACTION" | "ADMIN_API_CALL" | "WEBHOOK_SIGNATURE_FAIL" | "SSRF_BLOCKED" | "OPEN_REDIRECT_BLOCKED" | "INVALID_TOKEN"
  | "PASSWORD_CHANGED" | "TOTP_VERIFY_FAIL" | "IDOR_ATTEMPT" | "SECURITY_ALERT";
export type Severity = "INFO" | "WARN" | "CRITICAL";

const CRITICAL = new Set<string>(["IP_BLOCKED", "ACCOUNT_LOCKED", "2FA_DISABLED", "WEBHOOK_SIGNATURE_FAIL", "SSRF_BLOCKED"]);
const WARN = new Set<string>(["LOGIN_FAILED", "RATE_LIMIT_HIT", "TOTP_VERIFY_FAIL", "2FA_FAILED", "IDOR_ATTEMPT", "LOGIN_ATTEMPT_LOCKED", "OPEN_REDIRECT_BLOCKED", "INVALID_TOKEN"]);
export const severityOf = (event: string): Severity => (CRITICAL.has(event) ? "CRITICAL" : WARN.has(event) ? "WARN" : "INFO");

export interface AuditOptions {
  actor?: string | null;
  actorType?: "admin" | "customer" | "system" | "anonymous";
  ip?: string | null;
  userAgent?: string | null;
  key?: string | null;
  metadata?: Record<string, unknown>;
  severity?: Severity;
}

/**
 * Append-only security log. `log()` is fire-and-forget: it NEVER throws and NEVER blocks the caller.
 * CRITICAL events additionally fire a WhatsApp alert to Settings `admin.alert_phone` (also fire-and-forget).
 */
@Injectable()
export class SecurityAuditService {
  private readonly logger = new Logger("SecurityAudit");
  constructor(private readonly prisma: PrismaClient, private readonly moduleRef: ModuleRef) {
    setAuditSink((e, o) => this.log(e, o));
  }

  log(event: SecurityEvent | string, opts: AuditOptions = {}): void {
    try {
      const severity = opts.severity ?? severityOf(event);
      void this.prisma.securityAuditLog
        .create({
          data: {
            event, severity, actor: opts.actor ?? null, actorType: opts.actorType ?? (opts.actor ? "admin" : "system"),
            ip: opts.ip ?? null, userAgent: opts.userAgent?.slice(0, 300) ?? null, key: opts.key ?? null,
            metadata: opts.metadata ? (JSON.parse(JSON.stringify(opts.metadata)) as Prisma.InputJsonValue) : undefined,
          },
        })
        .catch((e: Error) => this.logger.warn(`audit write failed (${event}): ${e.message}`));
      if (severity === "CRITICAL") void this.alert(event, opts.ip ?? "unknown");
    } catch (e) {
      this.logger.warn(`audit log failed (${event}): ${(e as Error).message}`);
    }
  }

  private async alert(event: string, ip: string): Promise<void> {
    try {
      const row = await this.prisma.settings.findUnique({ where: { key: "admin.alert_phone" } });
      if (!row?.value) return;
      const wa = this.moduleRef.get(WhatsAppService, { strict: false });
      // Needs an approved WhatsApp template named "security_alert" ({event}, {ip}, {time}). CRITICAL alerts never depend on the active provider:
      // sendCritical() falls back to Meta direct (template, then plain text) when the selected BSP is unconfigured or failing.
      const time = new Date().toISOString();
      const text = `⚠️ NutroPact Security Alert: ${event} from IP ${ip} at ${time}. Log in to review.`;
      const r = await wa.sendCritical(row.value, "security_alert", [event, ip, time], text);
      this.log("SECURITY_ALERT", { severity: "INFO", metadata: { for: event, delivered: r.success, via: r.via, text } });
    } catch (e) {
      this.logger.warn(`alert failed: ${(e as Error).message}`);
    }
  }
}
