import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from "@nestjs/common";
import { InjectQueue, Process, Processor } from "@nestjs/bull";
import { createHmac, timingSafeEqual } from "crypto";
import type { Queue, Job } from "bull";
import { BirthdayGiftStatus, PrismaClient } from "@nutropact/database";
import type { UpdateBirthdayConfigDto, ConfirmGiftDto } from "./birthday-automation.dto";
import { SmsService } from "../sms/sms.service";
import { WhatsAppService } from "../whatsapp/whatsapp.service";
import { WalletLedgerService } from "../wallet/wallet-ledger.service";
import { loadWalletSettings } from "../wallet/wallet.config";
import { WalletNotifier, walletInr } from "../wallet/wallet.notifier";

export const BIRTHDAY_QUEUE = "birthday-automation";

function getSecret(): string | null {
  return process.env.BIRTHDAY_CONFIRM_SECRET ?? null;
}

function makeToken(giftOrderId: string): string {
  const secret = getSecret();
  if (!secret) throw new Error("BIRTHDAY_CONFIRM_SECRET not set");
  const ts = Math.floor(Date.now() / 1000).toString();
  const mac = createHmac("sha256", secret).update(`birthday-confirm:${giftOrderId}:${ts}`).digest("hex");
  return `${giftOrderId}|${ts}|${mac}`;
}

function verifyToken(token: string): { giftOrderId: string; ts: number } {
  const secret = getSecret();
  if (!secret) throw new BadRequestException("Confirmation service unavailable");
  const parts = token.split("|");
  if (parts.length !== 3) throw new BadRequestException("Invalid token");
  const [giftOrderId, ts, mac] = parts as [string, string, string];
  const expected = createHmac("sha256", secret).update(`birthday-confirm:${giftOrderId}:${ts}`).digest("hex");
  const eBuf = Buffer.from(expected, "hex");
  const mBuf = Buffer.from(mac, "hex");
  if (eBuf.length !== mBuf.length || !timingSafeEqual(eBuf, mBuf)) {
    throw new BadRequestException("Invalid token");
  }
  const tsNum = parseInt(ts, 10);
  if (isNaN(tsNum)) throw new BadRequestException("Invalid token");
  return { giftOrderId, ts: tsNum };
}

@Injectable()
export class BirthdayAutomationService implements OnModuleInit {
  private readonly logger = new Logger(BirthdayAutomationService.name);

  constructor(
    private readonly prisma: PrismaClient,
    @InjectQueue(BIRTHDAY_QUEUE) private readonly queue: Queue,
    private readonly sms: SmsService,
    private readonly whatsapp: WhatsAppService,
    private readonly ledger: WalletLedgerService,
    private readonly walletNotifier: WalletNotifier,
  ) {}

  onModuleInit() {
    if (!getSecret()) {
      this.logger.warn("BIRTHDAY_CONFIRM_SECRET is not set — birthday confirmation links will not work until it is configured");
    }
    if (process.env.BIRTHDAY_SCHEDULER_DISABLED === "true") return;

    const add = (name: string, cron: string) =>
      this.queue
        .add(name, {}, { repeat: { cron, tz: "UTC" }, jobId: `birthday-${name}`, removeOnComplete: true, removeOnFail: 20 })
        .catch((e: Error) => this.logger.warn(`could not schedule ${name}: ${e.message}`));

    void add("daily-scan", "0 3 * * *");     // 03:00 UTC — main birthday scan
    void add("reminder-scan", "0 * * * *");  // hourly — send reminders
    void add("expiry-scan", "30 * * * *");   // hourly :30 — expire unconfirmed gifts
  }

  // ── config ───────────────────────────────────────────────────────────────

  async getConfig() {
    return this.prisma.birthdayGiftConfig.findFirst({
      include: { bundleItems: { include: { product: { select: { id: true, name: true, images: true } } } } },
    });
  }

  async upsertConfig(dto: UpdateBirthdayConfigDto) {
    const existing = await this.prisma.birthdayGiftConfig.findFirst({ select: { id: true } });
    const { bundleItems, ...configData } = dto;

    if (existing) {
      if (bundleItems !== undefined) {
        await this.prisma.birthdayBundleItem.deleteMany({ where: { configId: existing.id } });
        if (bundleItems.length > 0) {
          await this.prisma.birthdayBundleItem.createMany({
            data: bundleItems.map((b) => ({ configId: existing.id, ...b })),
          });
        }
      }
      return this.prisma.birthdayGiftConfig.update({
        where: { id: existing.id },
        data: configData,
        include: { bundleItems: true },
      });
    }

    return this.prisma.birthdayGiftConfig.create({
      data: {
        ...configData,
        bundleItems: bundleItems
          ? { createMany: { data: bundleItems } }
          : undefined,
      },
      include: { bundleItems: true },
    });
  }

  // ── scans ────────────────────────────────────────────────────────────────

  async triggerDailyScan() {
    await this.queue.add("daily-scan", {}, { removeOnComplete: true });
    return { queued: true };
  }

  async runDailyScan() {
    const config = await this.prisma.birthdayGiftConfig.findFirst();
    // Admin → Wallet → Birthday credit replaces the gift-bundle flow, and works even when the gift automation is off.
    const wallet = await loadWalletSettings(this.prisma);
    // In staff-only test mode the wallet must not replace the gift flow for real customers, so the credit waits for "everyone".
    const walletBirthday = wallet.enabled && wallet.config.access.audience === "EVERYONE" && wallet.config.birthday.enabled && wallet.config.birthday.amountPaise > 0;
    if (!config?.enabled && !walletBirthday) return { skipped: true, reason: "disabled" };

    const today = new Date();
    const targetDate = new Date(today);
    targetDate.setDate(targetDate.getDate() + (config?.daysBeforeBirthday ?? 0));
    const mm = targetDate.getMonth() + 1;
    const dd = targetDate.getDate();

    // Find customers whose birthday (mm/dd) matches the target date and no gift order for this year
    const year = today.getFullYear();
    const customers = await this.prisma.customer.findMany({
      where: {
        dateOfBirth: { not: null },
        birthdayGiftOrders: { none: { birthdayYear: year } },
      },
      select: { id: true, firstName: true, lastName: true, phone: true, dateOfBirth: true, whatsappConsent: true },
    });

    // Admin → Wallet → Birthday credit: NutroPact Cash INSTEAD of the gift-bundle message (no gift order, no address needed).
    if (walletBirthday) {
      const b = wallet.config.birthday;
      const due = customers.filter((c) => c.dateOfBirth && new Date(c.dateOfBirth).getMonth() + 1 === mm && new Date(c.dateOfBirth).getDate() === dd);
      let credited = 0;
      for (const c of due) {
        try {
          const r = await this.prisma.$transaction((tx) => this.ledger.credit(tx, {
            customerId: c.id, bucket: "PROMO", type: "CREDIT_BIRTHDAY", amountPaise: b.amountPaise, key: `birthday:${c.id}:${year}`,
            referenceType: "BIRTHDAY", referenceId: String(year), expiresAt: new Date(Date.now() + b.expiryDays * 86_400_000), note: `Birthday gift ${year}`,
          }));
          if (r.created) { credited++; this.walletNotifier.notify(c.id, "A birthday gift from NutroPact", `happy birthday in advance! ${walletInr(b.amountPaise)} NutroPact Cash is waiting for you — use it within ${b.expiryDays} days.`); }
        } catch (e) { this.logger.warn(`birthday wallet credit failed for ${c.id}: ${(e as Error).message}`); }
      }
      return { processed: due.length, credited, reward: "WALLET_CREDIT" };
    }

    if (!config) return { skipped: true, reason: "disabled" };
    const eligible = customers.filter((c) => {
      if (!c.dateOfBirth || !c.phone) return false;
      const dob = new Date(c.dateOfBirth);
      return dob.getMonth() + 1 === mm && dob.getDate() === dd;
    }) as Array<typeof customers[0] & { phone: string }>;

    let sent = 0;
    for (const customer of eligible) {
      try {
        await this.sendBirthdayMessage(customer, config, year);
        sent++;
      } catch (e) {
        this.logger.warn(`birthday message failed for ${customer.id}: ${(e as Error).message}`);
      }
    }

    return { processed: eligible.length, sent };
  }

  async sendBirthdayMessage(
    customer: { id: string; firstName: string; lastName?: string | null; phone: string; whatsappConsent: boolean },
    config: { messageTemplate: string; skipAfterHours: number },
    year: number,
  ) {
    const tokenExpiresAt = new Date(Date.now() + config.skipAfterHours * 60 * 60 * 1000);
    const giftOrder = await this.prisma.birthdayGiftOrder.create({
      data: {
        customerId: customer.id,
        birthdayYear: year,
        tokenExpiresAt,
        messageSentAt: new Date(),
      },
    });

    const token = makeToken(giftOrder.id);
    const confirmUrl = `${process.env.FRONTEND_URL ?? "http://localhost:3000"}/confirm-gift?token=${encodeURIComponent(token)}`;
    const daysUntil = 7;
    const message = config.messageTemplate
      .replace(/\{\{name\}\}/g, customer.firstName)
      .replace(/\{\{days\}\}/g, String(daysUntil))
      .replace(/\{\{link\}\}/g, confirmUrl);

    if (customer.whatsappConsent) {
      await this.whatsapp.sendCritical(customer.phone, "birthday_gift", [], message).catch((e: Error) => this.logger.warn(`WA send failed: ${e.message}`));
    } else {
      await this.sms.sendRaw(customer.phone, message).catch((e: Error) => this.logger.warn(`SMS send failed: ${e.message}`));
    }

    return giftOrder;
  }

  async runReminderScan() {
    const config = await this.prisma.birthdayGiftConfig.findFirst();
    if (!config?.enabled) return { skipped: true };

    const reminderThreshold = new Date(Date.now() - config.reminderHours * 60 * 60 * 1000);
    const orders = await this.prisma.birthdayGiftOrder.findMany({
      where: {
        status: BirthdayGiftStatus.PENDING_CONFIRMATION,
        reminderSentAt: null,
        messageSentAt: { lte: reminderThreshold },
        tokenExpiresAt: { gt: new Date() },
      },
      include: { customer: { select: { id: true, firstName: true, phone: true, whatsappConsent: true } } },
    });

    for (const order of orders) {
      try {
        if (!order.customer.phone) continue;
        const token = makeToken(order.id);
        const confirmUrl = `${process.env.FRONTEND_URL ?? "http://localhost:3000"}/confirm-gift?token=${encodeURIComponent(token)}`;
        const message = `🎁 Reminder: Confirm your birthday gift here: ${confirmUrl}`;
        const c = order.customer;
        const phone = c.phone!;
        if (c.whatsappConsent) {
          await this.whatsapp.sendCritical(phone, "birthday_reminder", [], message).catch(() => void 0);
        } else {
          await this.sms.sendRaw(phone, message).catch(() => void 0);
        }
        await this.prisma.birthdayGiftOrder.update({
          where: { id: order.id },
          data: { reminderSentAt: new Date() },
        });
      } catch (e) {
        this.logger.warn(`reminder failed for ${order.id}: ${(e as Error).message}`);
      }
    }

    return { reminded: orders.length };
  }

  async runExpiryScan() {
    const result = await this.prisma.birthdayGiftOrder.updateMany({
      where: {
        status: BirthdayGiftStatus.PENDING_CONFIRMATION,
        tokenExpiresAt: { lt: new Date() },
      },
      data: { status: BirthdayGiftStatus.CANCELLED },
    });
    return { expired: result.count };
  }

  // ── confirmation flow ─────────────────────────────────────────────────────

  async getConfirmInfo(token: string) {
    const { giftOrderId, ts } = verifyToken(token);
    const now = Math.floor(Date.now() / 1000);
    if (now - ts > 7 * 24 * 60 * 60) throw new BadRequestException("Token expired");

    const order = await this.prisma.birthdayGiftOrder.findUnique({
      where: { id: giftOrderId },
      include: {
        customer: { select: { firstName: true, lastName: true, phone: true } },
      },
    });
    if (!order) throw new NotFoundException("Gift order not found");
    if (order.status !== BirthdayGiftStatus.PENDING_CONFIRMATION) {
      throw new BadRequestException(`Order already ${order.status.toLowerCase()}`);
    }
    if (order.tokenExpiresAt && order.tokenExpiresAt < new Date()) {
      throw new BadRequestException("Token expired");
    }

    return {
      giftOrderId: order.id,
      customerName: `${order.customer.firstName} ${order.customer.lastName ?? ""}`.trim(),
      birthdayYear: order.birthdayYear,
      status: order.status,
    };
  }

  async confirmGiftOrder(dto: ConfirmGiftDto) {
    const { giftOrderId, ts } = verifyToken(dto.token);
    const now = Math.floor(Date.now() / 1000);
    if (now - ts > 7 * 24 * 60 * 60) throw new BadRequestException("Token expired");

    const order = await this.prisma.birthdayGiftOrder.findUnique({ where: { id: giftOrderId } });
    if (!order) throw new NotFoundException("Gift order not found");
    if (order.status !== BirthdayGiftStatus.PENDING_CONFIRMATION) {
      throw new BadRequestException(`Order already ${order.status.toLowerCase()}`);
    }
    if (order.tokenExpiresAt && order.tokenExpiresAt < new Date()) {
      throw new BadRequestException("Token expired");
    }

    return this.prisma.birthdayGiftOrder.update({
      where: { id: giftOrderId },
      data: {
        status: BirthdayGiftStatus.CONFIRMED,
        confirmedAddress: dto.address as object,
        confirmedAt: new Date(),
      },
    });
  }

  // ── admin lists ───────────────────────────────────────────────────────────

  async getUpcomingBirthdays(days = 14) {
    const config = await this.prisma.birthdayGiftConfig.findFirst();
    const daysAhead = config?.daysBeforeBirthday ?? 7;
    const start = new Date();
    const end = new Date(Date.now() + (daysAhead + days) * 24 * 60 * 60 * 1000);

    const customers = await this.prisma.customer.findMany({
      where: { dateOfBirth: { not: null } },
      select: { id: true, firstName: true, lastName: true, phone: true, dateOfBirth: true },
    });

    const year = start.getFullYear();
    return customers
      .filter((c) => {
        if (!c.dateOfBirth) return false;
        const dob = new Date(c.dateOfBirth);
        const thisYear = new Date(year, dob.getMonth(), dob.getDate());
        return thisYear >= start && thisYear <= end;
      })
      .map((c) => ({
        ...c,
        nextBirthday: new Date(year, new Date(c.dateOfBirth!).getMonth(), new Date(c.dateOfBirth!).getDate()),
      }))
      .sort((a, b) => a.nextBirthday.getTime() - b.nextBirthday.getTime());
  }

  async getGiftOrders(page = 1, limit = 20, status?: BirthdayGiftStatus) {
    const skip = (page - 1) * limit;
    const where = status ? { status } : {};
    const [data, total] = await Promise.all([
      this.prisma.birthdayGiftOrder.findMany({
        skip,
        take: limit,
        where,
        orderBy: { createdAt: "desc" },
        include: { customer: { select: { firstName: true, lastName: true, phone: true } } },
      }),
      this.prisma.birthdayGiftOrder.count({ where }),
    ]);
    return { data, total, page, limit };
  }

  async skipOrder(id: string) {
    return this.prisma.birthdayGiftOrder.update({
      where: { id },
      data: { status: BirthdayGiftStatus.SKIPPED, skippedAt: new Date() },
    });
  }
}

@Processor(BIRTHDAY_QUEUE)
export class BirthdayQueueProcessor {
  private readonly logger = new Logger(BirthdayQueueProcessor.name);
  constructor(private readonly service: BirthdayAutomationService) {}

  @Process("daily-scan")
  async handleDailyScan(_job: Job) {
    const result = await this.service.runDailyScan();
    this.logger.log(`birthday daily scan: ${JSON.stringify(result)}`);
  }

  @Process("reminder-scan")
  async handleReminderScan(_job: Job) {
    const result = await this.service.runReminderScan();
    this.logger.log(`birthday reminder scan: ${JSON.stringify(result)}`);
  }

  @Process("expiry-scan")
  async handleExpiryScan(_job: Job) {
    const result = await this.service.runExpiryScan();
    this.logger.log(`birthday expiry scan: ${JSON.stringify(result)}`);
  }
}
