import { Injectable, Logger } from "@nestjs/common";
import { MetricsAlertRule, PrismaClient } from "@nutropact/database";
import { MailService } from "../../common/mail/mail.service";
import { WhatsAppService } from "../whatsapp/whatsapp.service";
import { aggregate, type Aggregate } from "./metrics-aggregate";
import { utcDay } from "./spend-sync/spend-sync.util";

const DAY = 86_400_000;
export const ALERT_METRICS = ["roas", "roi", "cpa", "poas", "mer", "acos"] as const;
export type AlertMetric = (typeof ALERT_METRICS)[number];

/** roi is shown as a percentage, acos as a percentage, cpa in rupees; the rest are ratios. The threshold is entered in the same units. */
export const displayValue = (metric: AlertMetric, a: Aggregate): number => (metric === "roi" ? a.roi * 100 : a[metric]);
const fmt = (metric: AlertMetric, v: number) => (metric === "roi" || metric === "acos" ? `${v.toFixed(2)}%` : metric === "cpa" ? `₹${v.toFixed(2)}` : `${v.toFixed(2)}x`);

export interface DeliveryResult { channel: "email" | "whatsapp"; to: string; ok: boolean; error?: string }

@Injectable()
export class AlertCheckerService {
  private readonly logger = new Logger(AlertCheckerService.name);
  constructor(private readonly prisma: PrismaClient, private readonly mail: MailService, private readonly whatsapp: WhatsAppService) {}

  /** Rolling-window value of the rule's metric ending on `date` (inclusive); null when no snapshot exists in the window. */
  async currentValue(rule: Pick<MetricsAlertRule, "metric" | "platform" | "campaignId" | "windowDays">, date: Date): Promise<number | null> {
    const end = utcDay(date), from = new Date(end.getTime() - (rule.windowDays - 1) * DAY);
    const rows = await this.prisma.marketingMetricSnapshot.findMany({ where: { date: { gte: from, lte: end }, platform: rule.platform ?? null, campaignId: rule.campaignId ?? null } });
    if (!rows.length) return null;
    return displayValue(rule.metric as AlertMetric, aggregate(rows));
  }

  message(rule: MetricsAlertRule, value: number | null, date: Date, test = false): string {
    const m = rule.metric as AlertMetric;
    return `${test ? "🧪 TEST — " : ""}⚠️ NutroPact Alert: ${rule.name}\n${m.toUpperCase()} (${rule.platform ?? "All platforms"}) = ${value === null ? "no data" : fmt(m, value)} — ${rule.condition} threshold of ${fmt(m, Number(rule.threshold))}\nPeriod: last ${rule.windowDays} day(s) | Date: ${date.toISOString().slice(0, 10)}`;
  }

  /** Sends to every recipient on every channel. Never throws; returns what happened per recipient. */
  async deliver(rule: MetricsAlertRule, text: string): Promise<DeliveryResult[]> {
    const out: DeliveryResult[] = [];
    for (const to of rule.recipients) {
      if (rule.channels.includes("email") && to.includes("@")) {
        const r = await this.mail.send(to, `NutroPact alert: ${rule.name}`, text).catch((e: Error) => ({ ok: false, reason: e.message }));
        out.push({ channel: "email", to, ok: !!(r as { ok: boolean }).ok, ...(!(r as { ok: boolean }).ok ? { error: String((r as { reason?: string }).reason ?? "not sent") } : {}) });
      }
      if (rule.channels.includes("whatsapp") && !to.includes("@")) {
        const r = await this.whatsapp.sendCritical(to, "metrics_alert", [rule.name, rule.metric.toUpperCase(), rule.condition], text).catch((e: Error) => ({ success: false, error: e.message }));
        out.push({ channel: "whatsapp", to, ok: r.success, ...(r.success ? {} : { error: r.error }) });
      }
    }
    return out;
  }

  async checkAlerts(date: Date): Promise<void> {
    const rules = await this.prisma.metricsAlertRule.findMany({ where: { isActive: true } });
    for (const rule of rules) {
      try {
        if (rule.lastFiredAt && rule.lastFiredAt.getTime() > Date.now() - rule.cooldownHours * 3_600_000) continue;
        const value = await this.currentValue(rule, date);
        if (value === null) continue;
        const t = Number(rule.threshold);
        if (!(rule.condition === "BELOW" ? value < t : value > t)) continue;
        const results = await this.deliver(rule, this.message(rule, value, date));
        // Only start the cooldown when something was actually delivered; otherwise the next run retries.
        if (results.some((r) => r.ok)) await this.prisma.metricsAlertRule.update({ where: { id: rule.id }, data: { lastFiredAt: new Date() } });
        else this.logger.warn(`alert "${rule.name}" triggered but no channel delivered: ${results.map((r) => `${r.channel}:${r.error}`).join(", ") || "no recipients"}`);
      } catch (e) { this.logger.error(`alert rule ${rule.id} failed: ${(e as Error).message}`); }
    }
  }
}
