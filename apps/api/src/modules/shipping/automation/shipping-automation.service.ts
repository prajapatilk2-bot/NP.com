import { InjectQueue } from "@nestjs/bull";
import { ConflictException, Injectable, Logger, OnModuleInit } from "@nestjs/common";
import { FulfillmentStatus, NdrStatus, OrderStatus, PaymentStatus, Prisma, PrismaClient, ShipmentStatus } from "@nutropact/database";
import type { Queue } from "bull";
import { InventoryService } from "../../inventory/inventory.service";
import { TriggerService } from "../../automation/trigger.service";
import { OrdersService } from "../../orders/orders.service";
import { PaymentsService } from "../../payments/payments.service";
import { formatWhatsAppPhone, WhatsAppService } from "../../whatsapp/whatsapp.service";
import type { AuthUser } from "../../../common/types/auth-user";
import { toJson } from "../../../common/utils/json.util";
import { PackagingService } from "../packaging/packaging.service";
import { ProviderFactory } from "../providers/provider.factory";
import type { CourierRate, TrackingUpdate } from "../providers/shipping-provider.interface";
import { matchZone } from "../zone-match";
import { HOUR, MIN, Q_AUTOMATION, Q_COD, Q_NDR, Q_TRACKING, TRACK } from "../shipping.constants";
import { ShippingSettingsService } from "../shipping-settings.service";
import { OrderSmsService } from "../../sms/order-sms.service";

export type Stage = "START" | "PACKAGING_CHECK" | "SELECT_COURIER" | "WALLET_CHECK" | "CREATE_SHIPMENT" | "CANCEL_SHIPMENT";
export interface AutomationJob { orderId: string; stage: Stage; retry?: number; holds?: number; providerId?: string; courierCode?: string; courierName?: string; rate?: number; estimatedDays?: number; slaRelaxed?: boolean }
export interface NdrJob { ndrId: string; stage: "WAIT_REPLY" | "FINAL" }

const BASE_JOB = { removeOnComplete: true, removeOnFail: 50, attempts: 1 } as const;
const last10 = (p?: string | null) => (p ?? "").replace(/\D/g, "").slice(-10);
const inr = (n: number) => String(Math.round(n * 100) / 100);
const frontend = () => (process.env.FRONTEND_URL ?? "http://localhost:3000").split(",")[0]!.trim().replace(/\/+$/, "");
const TERMINAL: ShipmentStatus[] = ["DELIVERED", "RTO_DELIVERED", "CANCELLED"];

type OrderFull = Prisma.OrderGetPayload<{ include: { items: true; customer: true; shipment: true; codConfirmation: true; partialCodPayment: true } }>;
interface Addr { firstName?: string; lastName?: string; addressLine1?: string; addressLine2?: string; city?: string; state?: string; pincode?: string; country?: string; phone?: string }

@Injectable()
export class ShippingAutomationService implements OnModuleInit {
  private readonly logger = new Logger(ShippingAutomationService.name);

  constructor(
    private readonly prisma: PrismaClient,
    @InjectQueue(Q_AUTOMATION) private readonly automationQ: Queue,
    @InjectQueue(Q_COD) private readonly codQ: Queue,
    @InjectQueue(Q_TRACKING) private readonly trackingQ: Queue,
    @InjectQueue(Q_NDR) private readonly ndrQ: Queue,
    private readonly settings: ShippingSettingsService,
    private readonly orderSms: OrderSmsService,
    private readonly factory: ProviderFactory,
    private readonly packaging: PackagingService,
    private readonly whatsapp: WhatsAppService,
    private readonly orders: OrdersService,
    private readonly payments: PaymentsService,
    private readonly inventory: InventoryService,
    private readonly triggers: TriggerService,
  ) {}

  onModuleInit() {
    this.whatsapp.registerInboundHandler((phone, text) => this.handleInboundMessage(phone, text));
    // Repeatable tracking poll (every 2h). Queue errors (Redis down) must never stop the API from booting.
    this.trackingQ.add({ kind: "poll" }, { repeat: { every: 2 * HOUR }, jobId: "poll-tracking", removeOnComplete: true, removeOnFail: 20 }).catch((e: Error) => this.logger.warn(`could not schedule tracking poll: ${e.message}`));
  }

  // ── trigger ─────────────────────────────────────────────────────────────

  /** Fire-and-forget: never throws and never awaits the pipeline. */
  initiateShipping(orderId: string): void {
    // Guard: respect automation.shipping_enabled setting
    this.settings.get("automation.shipping_enabled")
      .then((v) => {
        if (v === "false") { this.logger.log(`shipping automation disabled (automation.shipping_enabled=false); skipping order ${orderId}`); return; }
        return this.automationQ.add({ orderId, stage: "START" } satisfies AutomationJob, { ...BASE_JOB, jobId: `start-${orderId}` });
      })
      .catch((e: Error) => this.logger.error(`could not enqueue shipping for order ${orderId}: ${e.message}`));
  }

  private enqueue(job: AutomationJob, delayMs = 0) {
    return this.automationQ.add(job, { ...BASE_JOB, delay: delayMs });
  }

  // ── helpers ─────────────────────────────────────────────────────────────

  private loadOrder(orderId: string): Promise<OrderFull | null> {
    return this.prisma.order.findUnique({ where: { id: orderId }, include: { items: true, customer: true, shipment: true, codConfirmation: true, partialCodPayment: true } });
  }
  private addr = (o: { shippingAddress: Prisma.JsonValue }): Addr => (o.shippingAddress ?? {}) as Addr;
  private customerName(o: OrderFull) { const a = this.addr(o); return `${a.firstName ?? o.customer?.firstName ?? ""} ${a.lastName ?? o.customer?.lastName ?? ""}`.trim() || "Customer"; }
  private customerPhone(o: OrderFull) { return this.addr(o).phone || o.customer?.phone || o.guestPhone || ""; }

  /** WhatsApp to a customer (transactional). Never throws. */
  async notifyCustomer(o: OrderFull, template: string, params: string[]) {
    const phone = this.customerPhone(o);
    if (!phone) return false;
    const r = await this.whatsapp.sendTransactional(phone, template, params, o.customerId);
    return r.success;
  }

  /** WhatsApp to staff. Always logs; sending is skipped when no staff number / WhatsApp is configured. Never throws. */
  async alertStaff(message: string, template: "staff_alert" | "low_wallet_alert" = "staff_alert", params?: string[]) {
    this.logger.warn(`STAFF ALERT: ${message}`);
    try {
      const phone = await this.settings.get("shipping.staff_whatsapp");
      if (!phone) return;
      await this.whatsapp.sendTransactional(phone, template, params ?? [message.slice(0, 900)]);
    } catch (e) { this.logger.warn(`staff alert failed: ${(e as Error).message}`); }
  }

  /** Re-enqueue a stage with backoff (5m, 15m, 30m); after the last retry alert staff and stop. Never throws. */
  private async retryOrFail(job: AutomationJob, error: string, what: string, delays = [5 * MIN, 15 * MIN, 30 * MIN]) {
    const n = job.retry ?? 0;
    const order = await this.prisma.order.findUnique({ where: { id: job.orderId }, select: { orderNumber: true } });
    const ref = order?.orderNumber ?? job.orderId;
    this.logger.warn(`${what} failed for ${ref} (attempt ${n + 1}): ${error}`);
    if (n < delays.length) { await this.enqueue({ ...job, retry: n + 1 }, delays[n]); return; }
    await this.ensureShipment(job.orderId);
    await this.prisma.shipment.updateMany({ where: { orderId: job.orderId, awb: null }, data: { providerResponse: toJson({ error, stage: job.stage, at: new Date().toISOString() }) } });
    await this.alertStaff(`Order #${ref}: ${what} failed after ${delays.length + 1} attempts (${error.slice(0, 200)}). It is in the Shipping Verification queue for manual handling.`);
  }

  private async ensureShipment(orderId: string, data: { needsManualPackaging?: boolean } = {}) {
    return this.prisma.shipment.upsert({ where: { orderId }, create: { orderId, status: ShipmentStatus.PENDING_VERIFICATION, ...data }, update: data });
  }

  // ── pipeline ────────────────────────────────────────────────────────────

  async runStage(job: AutomationJob) {
    switch (job.stage) {
      case "START": return this.stageStart(job);
      case "PACKAGING_CHECK": return this.stagePackaging(job);
      case "SELECT_COURIER": return this.stageSelectCourier(job);
      case "WALLET_CHECK": return this.stageWallet(job);
      case "CREATE_SHIPMENT": return this.stageCreate(job);
      case "CANCEL_SHIPMENT": return this.stageCancel(job);
    }
  }

  private async stageStart(job: AutomationJob) {
    const o = await this.loadOrder(job.orderId);
    if (!o || o.status === OrderStatus.CANCELLED || o.shipment || o.codConfirmation) return; // idempotent
    if (o.paymentMethod !== "COD") { await this.enqueue({ orderId: o.id, stage: "PACKAGING_CHECK" }); return; } // prepaid & partial COD: nothing to confirm
    const phone = this.customerPhone(o);
    await this.prisma.codConfirmation.create({ data: { orderId: o.id, phone: formatWhatsAppPhone(phone) ?? phone, status: "SENT", expiresAt: new Date(Date.now() + 4 * HOUR) } });
    const sent = await this.notifyCustomer(o, "cod_confirmation", [this.customerName(o), o.orderNumber, inr(Number(o.totalAmount))]);
    if (!sent) await this.alertStaff(`Order #${o.orderNumber}: could not send the COD confirmation WhatsApp — call the customer. It will appear in Unconfirmed COD if not confirmed.`);
    await this.codQ.add({ orderId: o.id, stage: "COD_REMINDER" }, { ...BASE_JOB, delay: 2 * HOUR, jobId: `cod-reminder-${o.id}` });
    await this.codQ.add({ orderId: o.id, stage: "COD_EXPIRE" }, { ...BASE_JOB, delay: 4 * HOUR, jobId: `cod-expire-${o.id}` });
  }

  private async stagePackaging(job: AutomationJob) {
    const o = await this.loadOrder(job.orderId);
    if (!o || ![OrderStatus.CONFIRMED, OrderStatus.PROCESSING].some((s) => s === o.status)) return; // cancelled / not confirmed → nothing to ship
    if (o.shipment?.awb || o.shipment?.status === "CANCELLED") return;
    if (o.shipment?.packagingId) { await this.enqueue({ orderId: o.id, stage: "SELECT_COURIER" }); return; }

    const choice = await this.packaging.findBestBox(o.items.map((i) => ({ productId: i.productId, quantity: i.quantity })));
    if (choice.missing.length) {
      await this.ensureShipment(o.id, { needsManualPackaging: true });
      await this.alertStaff(`Order #${o.orderNumber} needs manual packaging — product dimensions missing for ${choice.missing.join(", ")}`);
      return;
    }
    if (!choice.box || !choice.fits) {
      await this.ensureShipment(o.id, { needsManualPackaging: true });
      await this.alertStaff(`Order #${o.orderNumber} needs manual packaging — ${choice.box ? "no box is large enough" : "no packaging materials are configured"}.`);
      return;
    }
    const box = choice.box;
    const holds = job.holds ?? 0;
    const hold = async (reason: string) => {
      if (holds >= 48) { // 24h
        await this.ensureShipment(o.id, { needsManualPackaging: true });
        await this.alertStaff(`Order #${o.orderNumber}: packaging "${box.name}" has been out of stock for 24h. Moved to manual verification.`);
        return;
      }
      if (holds % 6 === 0) await this.alertStaff(`Order #${o.orderNumber}: packaging ${box.name} ${reason}. Please restock or manually assign alternative.`);
      await this.enqueue({ orderId: o.id, stage: "PACKAGING_CHECK", holds: holds + 1 }, 30 * MIN);
    };
    if (!choice.inStock) return hold("out of stock");

    // Atomic: the stock decrement and the shipment (with packagingId) commit together, and only for a confirmed order.
    const ok = await this.prisma.$transaction(async (tx) => {
      const dec = await tx.packagingMaterial.updateMany({ where: { id: box.id, stock: { gte: 1 } }, data: { stock: { decrement: 1 } } });
      if (dec.count === 0) return false;
      const totalWeightGrams = this.packaging.calculateTotalWeight(choice.items, box);
      await tx.shipment.upsert({
        where: { orderId: o.id },
        create: { orderId: o.id, packagingId: box.id, totalWeightGrams, declaredValue: Number(o.totalAmount), status: ShipmentStatus.PENDING_VERIFICATION },
        update: { packagingId: box.id, totalWeightGrams, declaredValue: Number(o.totalAmount), needsManualPackaging: false },
      });
      return true;
    });
    if (!ok) return hold("ran out of stock");
    const fresh = await this.prisma.packagingMaterial.findUnique({ where: { id: box.id } });
    if (fresh && fresh.stock <= fresh.reorderLevel) await this.alertStaff(`Low packaging stock: ${fresh.name} has ${fresh.stock} left (reorder level ${fresh.reorderLevel}).`);
    await this.enqueue({ orderId: o.id, stage: "SELECT_COURIER" });
  }

  /** SLA days for a pincode: the matching zone's maxDeliveryDays, else shipping.default_sla_days. */
  async slaFor(pincode: string, state?: string | null): Promise<{ days: number; zone: string | null }> {
    const zone = matchZone(await this.prisma.shippingZone.findMany({ where: { isActive: true } }), pincode, state);
    if (zone) return { days: zone.maxDeliveryDays, zone: zone.name };
    return { days: await this.settings.num("shipping.default_sla_days", 7), zone: null };
  }

  /**
   * What the courier collects: ONLY the balance due on delivery, from the integer-paise column PricingService wrote at order time
   * (full total for COD incl. the COD fee; total minus the advance for partial COD; 0 for prepaid).
   */
  private codAmountFor(o: OrderFull): number {
    if (o.paymentMethod === "COD" || o.paymentMethod === "PARTIAL_COD") return o.codAmountPaise / 100;
    return 0;
  }

  private async stageSelectCourier(job: AutomationJob) {
    const o = await this.loadOrder(job.orderId);
    if (!o || o.status === OrderStatus.CANCELLED || !o.shipment || o.shipment.awb) return;
    const pickup = (await this.settings.get("shipping.pickup_pincode")).trim();
    if (!pickup) { await this.alertStaff(`Order #${o.orderNumber}: shipping.pickup_pincode is not set — set it in Settings. The shipment is in the verification queue.`); return; }
    const delivery = this.addr(o).pincode ?? "";
    const sla = (await this.slaFor(delivery, this.addr(o).state ?? null)).days;
    const codAmount = this.codAmountFor(o);
    const weight = o.shipment.totalWeightGrams ?? 500;

    const providers = await this.prisma.shippingProvider.findMany({ where: { isEnabled: true }, orderBy: [{ priority: "asc" }, { createdAt: "asc" }] });
    if (!providers.length) { await this.alertStaff(`Order #${o.orderNumber}: no shipping provider is enabled. Enable one under Shipping → Providers.`); return; }
    const all: Array<CourierRate & { providerId: string }> = [];
    const errors: string[] = [];
    for (const p of providers) {
      try {
        const prov = await this.factory.getProvider(p.id);
        if (!(await prov.isConfigured())) { errors.push(`${p.name}: not configured`); continue; }
        for (const r of await prov.checkServiceability({ pickupPincode: pickup, deliveryPincode: delivery, weightGrams: weight, codAmount })) all.push({ ...r, providerId: p.id });
      } catch (e) { errors.push(`${p.name}: ${(e as Error).message}`); }
    }
    if (!all.length && errors.length === providers.length) return this.retryOrFail(job, errors.join("; "), "Courier lookup"); // every provider unreachable → retry

    const pick = (slaDays: number) => all.filter((r) => r.estimatedDays <= slaDays && (codAmount === 0 || r.codAvailable)).sort((a, b) => a.estimatedDays - b.estimatedDays || a.rate - b.rate);
    let ranked = pick(sla);
    if (!ranked.length) ranked = pick(sla + 2); // relax SLA by 2 days
    const top = ranked[0];
    if (!top) {
      await this.alertStaff(`Order #${o.orderNumber}: no courier can deliver to ${delivery} within ${sla + 2} days${codAmount ? " with COD" : ""}${errors.length ? ` (${errors.join("; ").slice(0, 200)})` : ""}. Please arrange shipping manually.`);
      return;
    }
    await this.prisma.shipment.update({ where: { orderId: o.id }, data: { providerId: top.providerId, courierCode: top.courierCode, courierName: top.courierName } });
    await this.enqueue({ orderId: o.id, stage: "WALLET_CHECK", providerId: top.providerId, courierCode: top.courierCode, courierName: top.courierName, rate: top.rate, estimatedDays: top.estimatedDays });
  }

  private async stageWallet(job: AutomationJob) {
    const o = await this.loadOrder(job.orderId);
    if (!o || o.status === OrderStatus.CANCELLED || !o.shipment || o.shipment.awb || !job.providerId) return;
    let balance: number | null;
    try { balance = await (await this.factory.getProvider(job.providerId)).getWalletBalance(); }
    catch (e) { return this.retryOrFail(job, (e as Error).message, "Wallet check"); }
    const required = (job.rate ?? 0) * 1.2;
    if (balance === null || balance >= required) { await this.enqueue({ ...job, stage: "CREATE_SHIPMENT", retry: 0 }); return; }

    const holds = job.holds ?? 0;
    const pname = (await this.prisma.shippingProvider.findUnique({ where: { id: job.providerId }, select: { name: true } }))?.name ?? "Shipping";
    if (holds >= 48) {
      await this.alertStaff(`⚠️ Shipping wallet for ${pname} was not recharged within 24h. Order #${o.orderNumber} moved to manual verification (balance ₹${inr(balance)}, required ₹${inr(required)}).`);
      return;
    }
    if (holds % 4 === 0) await this.alertStaff(`Wallet low for ${pname}`, "low_wallet_alert", [pname, inr(balance), o.orderNumber]);
    await this.enqueue({ ...job, holds: holds + 1 }, 30 * MIN);
  }

  private async stageCreate(job: AutomationJob) {
    const o = await this.loadOrder(job.orderId);
    if (!o || o.status === OrderStatus.CANCELLED || !o.shipment || o.shipment.awb || !job.providerId || !job.courierCode) return;
    const a = this.addr(o);
    try {
      const [prov, box, products] = await Promise.all([
        this.factory.getProvider(job.providerId),
        o.shipment.packagingId ? this.prisma.packagingMaterial.findUnique({ where: { id: o.shipment.packagingId } }) : null,
        this.prisma.product.findMany({ where: { id: { in: o.items.map((i) => i.productId) } }, select: { id: true, weightGrams: true } }),
      ]);
      const w = new Map(products.map((p) => [p.id, p.weightGrams ?? 0]));
      const res = await prov.createShipment({
        orderId: o.id, orderNumber: o.orderNumber, customerName: this.customerName(o), customerPhone: this.customerPhone(o), customerEmail: o.customer?.email ?? o.guestEmail ?? "",
        deliveryAddress: { line1: a.addressLine1 ?? "", line2: a.addressLine2, city: a.city ?? "", state: a.state ?? "", pincode: a.pincode ?? "", country: a.country ?? "IN" },
        items: o.items.map((i) => ({ name: i.name, sku: i.sku, quantity: i.quantity, unitPrice: Number(i.price), weightGrams: w.get(i.productId) ?? 0 })),
        totalWeightGrams: o.shipment.totalWeightGrams ?? 500, declaredValue: Number(o.totalAmount), codAmount: this.codAmountFor(o), courierCode: job.courierCode,
        lengthCm: box?.lengthCm ?? 10, widthCm: box?.widthCm ?? 10, heightCm: box?.heightCm ?? 10, pickupPincode: (await this.settings.get("shipping.pickup_pincode")) || undefined,
      });
      await this.prisma.$transaction([
        this.prisma.shipment.update({
          where: { orderId: o.id },
          data: { providerId: job.providerId, awb: res.awb, courierName: res.courierName, courierCode: res.courierCode, labelUrl: res.labelUrl || null, providerShipmentId: res.providerShipmentId, estimatedDeliveryDate: res.estimatedDeliveryDate, providerResponse: toJson(res.providerResponse ?? {}), status: ShipmentStatus.PENDING_VERIFICATION }, // a human must verify before dispatch
        }),
        this.prisma.shipmentTracking.create({ data: { shipmentId: o.shipment.id, status: TRACK.CREATED, description: `Shipment created with ${res.courierName}`, timestamp: new Date() } }),
      ]);
    } catch (e) {
      await this.prisma.shipment.update({ where: { orderId: o.id }, data: { providerResponse: toJson({ error: (e as Error).message, at: new Date().toISOString() }) } }).catch(() => undefined);
      await this.alertStaff(`Order #${o.orderNumber} shipment creation failed: ${(e as Error).message.slice(0, 200)}`);
      await this.retryOrFail(job, (e as Error).message, "Shipment creation");
    }
  }

  /** Order cancelled: cancel the courier booking (best effort) and close the shipment. Packaging stock is not returned (it may be used). */
  private async stageCancel(job: AutomationJob) {
    const s = await this.prisma.shipment.findUnique({ where: { orderId: job.orderId } });
    if (!s || ["DELIVERED", "RTO_DELIVERED", "CANCELLED"].includes(s.status)) return;
    if (s.awb && s.providerId) {
      try { await (await this.factory.getAnyProvider(s.providerId)).cancelShipment(s.awb); }
      catch (e) { await this.alertStaff(`Order ${job.orderId} was cancelled but cancelling AWB ${s.awb} with the courier failed (${(e as Error).message.slice(0, 120)}). Please cancel it manually.`); }
    }
    await this.prisma.shipment.update({ where: { id: s.id }, data: { status: ShipmentStatus.CANCELLED } });
  }

  // ── COD confirmation ────────────────────────────────────────────────────

  async codReminder(orderId: string) {
    const c = await this.prisma.codConfirmation.findUnique({ where: { orderId }, include: { order: true } });
    if (!c || c.status !== "SENT") return;
    const o = await this.loadOrder(orderId);
    if (!o) return;
    await this.notifyCustomer(o, "shipping_update", [this.customerName(o), `Reminder: your order #${o.orderNumber} is waiting for your confirmation. Reply YES to confirm or NO to cancel.`]);
    await this.prisma.codConfirmation.update({ where: { orderId }, data: { reminderSentAt: new Date() } });
  }

  async codExpire(orderId: string) {
    const flipped = await this.prisma.codConfirmation.updateMany({ where: { orderId, status: "SENT" }, data: { status: "EXPIRED" } });
    if (flipped.count === 0) return; // answered in time
    const o = await this.loadOrder(orderId);
    if (!o) return;
    // The order is NOT cancelled automatically: it waits in the Unconfirmed COD queue (stock stays reserved) for staff to call, confirm or cancel.
    if (o.shipment && !o.shipment.awb) await this.prisma.shipment.update({ where: { orderId }, data: { status: ShipmentStatus.CANCELLED } });
    await this.notifyCustomer(o, "shipping_update", [this.customerName(o), `We did not receive confirmation for order #${o.orderNumber}, so it has been put on hold. Our team may call you — or reply YES to this message to revive it.`]);
    await this.alertStaff(`Order #${o.orderNumber} moved to the Unconfirmed COD queue (no customer confirmation within 4h).`);
  }

  private async removeCodJobs(orderId: string) {
    for (const id of [`cod-reminder-${orderId}`, `cod-expire-${orderId}`]) { try { await (await this.codQ.getJob(id))?.remove(); } catch { /* already running/gone */ } }
  }

  /** CONFIRMED path (WhatsApp YES or staff "Manually Confirm"). Returns false when it was not awaiting confirmation. */
  async confirmCod(orderId: string, actor: string): Promise<boolean> {
    const flipped = await this.prisma.codConfirmation.updateMany({ where: { orderId, status: { in: ["SENT", "EXPIRED"] } }, data: { status: "CONFIRMED", confirmedAt: new Date() } });
    if (flipped.count === 0) return false;
    await this.removeCodJobs(orderId);
    await this.orders.confirmCodOrder(orderId, actor);
    await this.prisma.shipment.deleteMany({ where: { orderId, status: ShipmentStatus.CANCELLED, awb: null } }); // clear the shipment cancelled by an earlier expiry
    await this.enqueue({ orderId, stage: "PACKAGING_CHECK" });
    return true;
  }

  async rejectCod(orderId: string, actor: string, status: "REJECTED" | "EXPIRED" = "REJECTED"): Promise<boolean> {
    const flipped = await this.prisma.codConfirmation.updateMany({ where: { orderId, status: { in: ["SENT", "EXPIRED"] } }, data: { status } });
    if (flipped.count === 0) return false;
    await this.removeCodJobs(orderId);
    const o = await this.loadOrder(orderId);
    try { await this.orders.cancel(orderId, { type: actor === "customer" ? "customer" : "admin", id: actor === "customer" ? o?.customerId ?? undefined : actor }, actor === "customer" ? "COD order cancelled by customer reply" : "Unconfirmed COD order cancelled by staff"); }
    catch (e) { this.logger.warn(`cancel after COD rejection failed: ${(e as Error).message}`); }
    if (o) await this.notifyCustomer(o, "shipping_update", [this.customerName(o), actor === "customer" ? `Order #${o.orderNumber} cancelled as requested. We hope to serve you again soon.` : `Order #${o.orderNumber} has been cancelled as we could not confirm it. We hope to serve you again soon.`]);
    return true;
  }

  // ── inbound WhatsApp replies ────────────────────────────────────────────

  static parseReply(text: string): "YES" | "NO" | null {
    const t = text.toLowerCase();
    if (/\b(no|cancel|return|2)\b/.test(t)) return "NO";
    if (/\b(yes|y|confirm|confirmed|ok|okay|reschedule|1)\b/.test(t)) return "YES";
    return null;
  }

  async handleInboundMessage(from: string, text: string) {
    const reply = ShippingAutomationService.parseReply(text);
    if (!reply) return;
    const key = last10(from);
    if (key.length < 10) return;
    // 1. COD confirmation awaiting an answer.
    const cods = await this.prisma.codConfirmation.findMany({ where: { status: "SENT" }, orderBy: { sentAt: "desc" } });
    const cod = cods.find((c) => last10(c.phone) === key);
    if (cod) { if (reply === "YES") await this.confirmCod(cod.orderId, "customer"); else await this.rejectCod(cod.orderId, "customer"); return; }
    // 2. Open NDR.
    const ndrs = await this.prisma.ndrRecord.findMany({ where: { status: NdrStatus.OPEN }, orderBy: { createdAt: "desc" }, include: { shipment: { include: { order: { include: { customer: true } } } } } });
    const ndr = ndrs.find((n) => last10((n.shipment.order.shippingAddress as Addr | null)?.phone ?? n.shipment.order.customer?.phone ?? n.shipment.order.guestPhone) === key);
    if (ndr) { if (reply === "YES") await this.requestReattempt(ndr.id, "customer"); else await this.markNdrRto(ndr.id, "customer"); }
  }

  // ── tracking ────────────────────────────────────────────────────────────

  async pollTracking() {
    const shipments = await this.prisma.shipment.findMany({ where: { status: { in: ["PICKUP_SCHEDULED", "IN_TRANSIT", "OUT_FOR_DELIVERY", "NDR", "RTO_INITIATED"] }, awb: { not: null }, providerId: { not: null } } });
    for (const s of shipments) {
      try {
        const prov = await this.factory.getAnyProvider(s.providerId!);
        await this.applyTracking(s.id, await prov.getTracking(s.awb!));
      } catch (e) { this.logger.warn(`tracking poll failed for shipment ${s.id}: ${(e as Error).message}`); } // one bad shipment/provider never stops the batch
    }
  }

  /** Webhook + poll path. Only events newer than the latest known one are applied. */
  async applyTracking(shipmentId: string, updates: TrackingUpdate[]) {
    const sorted = [...updates].map((u) => ({ ...u, timestamp: new Date(u.timestamp) })).sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
    for (const u of sorted) {
      const s = await this.prisma.shipment.findUnique({ where: { id: shipmentId }, include: { order: { include: { items: true, customer: true, shipment: true, codConfirmation: true, partialCodPayment: true } } } });
      if (!s) return;
      const dupe = await this.prisma.shipmentTracking.findFirst({ where: { shipmentId, status: u.status, timestamp: u.timestamp } });
      if (dupe) continue;
      const newest = await this.prisma.shipmentTracking.findFirst({ where: { shipmentId, status: { not: TRACK.CREATED } }, orderBy: { timestamp: "desc" }, select: { timestamp: true } });
      if (newest && u.timestamp <= newest.timestamp) continue;
      const hadInTransit = !!(await this.prisma.shipmentTracking.findFirst({ where: { shipmentId, status: TRACK.IN_TRANSIT }, select: { id: true } }));
      await this.prisma.shipmentTracking.create({ data: { shipmentId, status: u.status, location: u.location, description: u.description, timestamp: u.timestamp } });
      await this.onMilestone(s, s.order as OrderFull, u, hadInTransit);
    }
  }

  private async onMilestone(s: Prisma.ShipmentGetPayload<object>, o: OrderFull, u: TrackingUpdate, hadInTransit: boolean) {
    if (TERMINAL.includes(s.status) && u.status !== TRACK.RTO_DELIVERED) return;
    const name = this.customerName(o);
    const track = s.trackingUrl || `${frontend()}/track-order`;
    const setStatus = (status: ShipmentStatus, extra: Prisma.ShipmentUpdateInput = {}) => this.prisma.shipment.update({ where: { id: s.id }, data: { status, ...extra } });
    const markShipped = async () => { // order → SHIPPED once the parcel is with the courier
      const n = await this.prisma.order.updateMany({ where: { id: o.id, status: { in: [OrderStatus.CONFIRMED, OrderStatus.PROCESSING] } }, data: { status: OrderStatus.SHIPPED, fulfillmentStatus: FulfillmentStatus.FULFILLED } });
      if (n.count) await this.prisma.orderStatusHistory.create({ data: { orderId: o.id, fromStatus: o.status, toStatus: OrderStatus.SHIPPED, note: `Picked up by ${s.courierName ?? "courier"}`, createdBy: "shipping" } });
    };
    const mark = (status: string) => this.prisma.shipmentTracking.updateMany({ where: { shipmentId: s.id, status, notifiedAt: null }, data: { notifiedAt: new Date() } });

    switch (u.status) {
      case TRACK.PICKED_UP:
        await setStatus(ShipmentStatus.IN_TRANSIT, { handedToCourierAt: s.handedToCourierAt ?? new Date() }); await markShipped();
        this.orderSms.notify(o.id, "order_shipped");
        if (await this.notifyCustomer(o, "order_shipped_tracking", [name, o.orderNumber, s.courierName ?? "our courier partner", track])) await mark(u.status);
        break;
      case TRACK.IN_TRANSIT:
        if (s.status === ShipmentStatus.OUT_FOR_DELIVERY) break; // never regress
        await setStatus(ShipmentStatus.IN_TRANSIT); await markShipped();
        if (!hadInTransit && await this.notifyCustomer(o, "shipping_update", [name, `Order #${o.orderNumber} is on its way! ${s.estimatedDeliveryDate ? `Expected delivery by ${s.estimatedDeliveryDate.toDateString()}.` : ""}`.trim()])) await mark(u.status);
        break;
      case TRACK.OUT_FOR_DELIVERY:
        await setStatus(ShipmentStatus.OUT_FOR_DELIVERY); await markShipped();
        this.orderSms.notify(o.id, "order_ofd");
        if (await this.notifyCustomer(o, "out_for_delivery", [name, o.orderNumber])) await mark(u.status);
        break;
      case TRACK.DELIVERED:
        await this.markDelivered(s.id, "courier", u.timestamp);
        this.orderSms.notify(o.id, "order_delivered");
        if (await this.notifyCustomer(o, "order_delivered_review", [name, o.orderNumber, `${frontend()}/account/orders/${o.orderNumber}`])) await mark(u.status);
        break;
      case TRACK.NDR: await this.openNdr(s.id, u.ndrReason ?? u.description ?? "Delivery attempt failed", o); break;
      case TRACK.RTO_INITIATED:
        if (s.status !== ShipmentStatus.RTO_INITIATED) { await setStatus(ShipmentStatus.RTO_INITIATED); await this.prisma.ndrRecord.updateMany({ where: { shipmentId: s.id, status: { in: [NdrStatus.OPEN, NdrStatus.REATTEMPT_REQUESTED] } }, data: { status: NdrStatus.RTO } }); await this.alertStaff(`Order #${o.orderNumber} (AWB ${s.awb}) is being returned to origin (RTO).`); }
        break;
      case TRACK.RTO_DELIVERED: await this.handleRtoDelivered(s.id); break;
      case TRACK.CANCELLED: await setStatus(ShipmentStatus.CANCELLED); break;
    }
  }

  /** Shared by the courier DELIVERED event and the admin "mark delivered" action. */
  async markDelivered(shipmentId: string, by: string, at = new Date()) {
    const s = await this.prisma.shipment.findUnique({ where: { id: shipmentId }, include: { order: true } });
    if (!s) return;
    const moved = await this.prisma.shipment.updateMany({ where: { id: shipmentId, status: { notIn: ["DELIVERED", "RTO_DELIVERED", "CANCELLED"] } }, data: { status: ShipmentStatus.DELIVERED, deliveredAt: at } });
    if (!moved.count) return;
    await this.prisma.ndrRecord.updateMany({ where: { shipmentId, status: { in: [NdrStatus.OPEN, NdrStatus.REATTEMPT_REQUESTED] } }, data: { status: NdrStatus.RESOLVED, resolvedAt: new Date() } });
    const cod = s.order.paymentMethod !== "PREPAID"; // cash collected by the courier (remittance reconciliation is a TODO)
    const n = await this.prisma.order.updateMany({ where: { id: s.orderId, status: { in: [OrderStatus.CONFIRMED, OrderStatus.PROCESSING, OrderStatus.SHIPPED] } }, data: { status: OrderStatus.DELIVERED, fulfillmentStatus: FulfillmentStatus.FULFILLED, ...(cod ? { paymentStatus: PaymentStatus.PAID } : {}) } });
    if (n.count) { await this.prisma.orderStatusHistory.create({ data: { orderId: s.orderId, fromStatus: s.order.status, toStatus: OrderStatus.DELIVERED, note: "Delivered", createdBy: by } }); this.triggers.fireOrderDelivered(s.orderId); }
  }

  // ── NDR ─────────────────────────────────────────────────────────────────

  async openNdr(shipmentId: string, reason: string, order?: OrderFull) {
    const s = await this.prisma.shipment.findUnique({ where: { id: shipmentId }, include: { order: { include: { items: true, customer: true, shipment: true, codConfirmation: true, partialCodPayment: true } } } });
    if (!s) return;
    const o = order ?? (s.order as OrderFull);
    const existing = await this.prisma.ndrRecord.findFirst({ where: { shipmentId, status: { in: [NdrStatus.OPEN, NdrStatus.REATTEMPT_REQUESTED] } } });
    const rec = existing
      ? await this.prisma.ndrRecord.update({ where: { id: existing.id }, data: { attempts: { increment: 1 }, reason: reason.slice(0, 300), status: NdrStatus.OPEN, reattemptRequestedAt: null } })
      : await this.prisma.ndrRecord.create({ data: { shipmentId, reason: reason.slice(0, 300) } });
    await this.prisma.shipment.update({ where: { id: shipmentId }, data: { status: ShipmentStatus.NDR } });
    if (await this.notifyCustomer(o, "ndr_customer", [this.customerName(o), o.orderNumber, reason.slice(0, 120)])) await this.prisma.ndrRecord.update({ where: { id: rec.id }, data: { customerNotifiedAt: new Date() } });
    else await this.alertStaff(`Order #${o.orderNumber}: delivery failed (${reason.slice(0, 100)}) and the customer could not be reached on WhatsApp — please call.`);
    await this.ndrQ.add({ ndrId: rec.id, stage: "WAIT_REPLY" } satisfies NdrJob, { ...BASE_JOB, delay: 24 * HOUR, jobId: `ndr-wait-${rec.id}-${rec.attempts}` });
  }

  async ndrStage(job: NdrJob) {
    const rec = await this.prisma.ndrRecord.findUnique({ where: { id: job.ndrId }, include: { shipment: { include: { order: { include: { items: true, customer: true, shipment: true, codConfirmation: true, partialCodPayment: true } } } } } });
    if (!rec || rec.status !== NdrStatus.OPEN) return; // customer already replied / staff acted
    const o = rec.shipment.order as OrderFull;
    if (job.stage === "WAIT_REPLY") {
      await this.notifyCustomer(o, "shipping_update", [this.customerName(o), `Last chance: we still need your reply for order #${o.orderNumber}. Reply YES to reschedule delivery or NO to return the order — otherwise it will be returned to us in 12 hours.`]);
      await this.ndrQ.add({ ndrId: rec.id, stage: "FINAL" } satisfies NdrJob, { ...BASE_JOB, delay: 12 * HOUR, jobId: `ndr-final-${rec.id}-${rec.attempts}` });
      return;
    }
    await this.markNdrRto(rec.id, "auto");
  }

  async requestReattempt(ndrId: string, by: string) {
    const claimed = await this.prisma.ndrRecord.updateMany({ where: { id: ndrId, status: NdrStatus.OPEN }, data: { status: NdrStatus.REATTEMPT_REQUESTED, reattemptRequestedAt: new Date() } });
    if (!claimed.count) return false;
    const rec = await this.prisma.ndrRecord.findUniqueOrThrow({ where: { id: ndrId }, include: { shipment: { include: { order: true } } } });
    const s = rec.shipment;
    try {
      if (!s.providerId || !s.awb) throw new Error("shipment has no courier/AWB");
      await (await this.factory.getAnyProvider(s.providerId)).requestReattempt(s.awb);
    } catch (e) { // The customer's wish is recorded; staff finish it with the courier.
      await this.alertStaff(`Order #${s.order.orderNumber}: re-attempt requested (${by}) but the courier API call failed (${(e as Error).message.slice(0, 150)}). Please request it manually (AWB ${s.awb}).`);
    }
    return true;
  }

  async markNdrRto(ndrId: string, by: string) {
    const claimed = await this.prisma.ndrRecord.updateMany({ where: { id: ndrId, status: { in: [NdrStatus.OPEN, NdrStatus.REATTEMPT_REQUESTED] } }, data: { status: NdrStatus.RTO, resolvedAt: new Date() } });
    if (!claimed.count) return false;
    const rec = await this.prisma.ndrRecord.findUniqueOrThrow({ where: { id: ndrId }, include: { shipment: { include: { order: { include: { items: true, customer: true, shipment: true, codConfirmation: true, partialCodPayment: true } } } } } });
    await this.prisma.shipment.update({ where: { id: rec.shipmentId }, data: { status: ShipmentStatus.RTO_INITIATED } });
    const o = rec.shipment.order as OrderFull;
    await this.notifyCustomer(o, "shipping_update", [this.customerName(o), `Order #${o.orderNumber} is being returned to us.`]);
    await this.alertStaff(`Order #${o.orderNumber} (AWB ${rec.shipment.awb}) moved to RTO (${by}). TODO: ask the courier to return it if it has not already.`);
    return true;
  }

  // ── RTO ─────────────────────────────────────────────────────────────────

  async handleRtoDelivered(shipmentId: string) {
    const moved = await this.prisma.shipment.updateMany({ where: { id: shipmentId, status: { notIn: ["RTO_DELIVERED", "DELIVERED", "CANCELLED"] } }, data: { status: ShipmentStatus.RTO_DELIVERED } });
    if (!moved.count) return;
    const s = await this.prisma.shipment.findUniqueOrThrow({ where: { id: shipmentId }, include: { order: true } });
    await this.prisma.ndrRecord.updateMany({ where: { shipmentId, status: { in: [NdrStatus.OPEN, NdrStatus.REATTEMPT_REQUESTED] } }, data: { status: NdrStatus.RTO, resolvedAt: new Date() } });
    await this.restockShipment(shipmentId);
    let refundNote = "";
    if ((s.order.paymentMethod === "PREPAID" || s.order.paymentMethod === "WALLET") && s.order.paymentStatus === PaymentStatus.PAID) {
      try { await this.refundShipment(shipmentId); refundNote = " Prepaid payment refund initiated."; }
      catch (e) { refundNote = ` Refund FAILED (${(e as Error).message.slice(0, 100)}) — please refund manually.`; }
    } else {
      await this.prisma.order.updateMany({ where: { id: s.orderId, status: { in: [OrderStatus.CONFIRMED, OrderStatus.PROCESSING, OrderStatus.SHIPPED] } }, data: { status: OrderStatus.CANCELLED } });
      await this.prisma.orderStatusHistory.create({ data: { orderId: s.orderId, fromStatus: s.order.status, toStatus: OrderStatus.CANCELLED, note: "Returned to origin (RTO)", createdBy: "shipping" } });
      // COD / partial COD: nothing was collected on delivery, but NutroPact Cash used on the order goes back to the wallet.
      if (s.order.walletPaise > 0) {
        try { const r = await this.payments.settleOrderRefund(s.orderId, { reason: "RTO — parcel returned", actor: "shipping", refundOnline: false }); if (r.walletReturnedPaise) refundNote = ` ₹${r.walletReturnedPaise / 100} returned to NutroPact Cash.`; }
        catch (e) { refundNote = ` Wallet refund FAILED (${(e as Error).message.slice(0, 100)}) — please refund manually.`; }
      }
    }
    await this.alertStaff(`RTO received for order #${s.order.orderNumber}. Stock restocked.${refundNote}`);
  }

  /** Idempotent (restockedAt guard). Returns false when already restocked. */
  async restockShipment(shipmentId: string): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const claimed = await tx.shipment.updateMany({ where: { id: shipmentId, restockedAt: null }, data: { restockedAt: new Date() } });
      if (!claimed.count) return false;
      const s = await tx.shipment.findUniqueOrThrow({ where: { id: shipmentId }, include: { order: { include: { items: true } } } });
      for (const it of s.order.items) await this.inventory.restock(it.variantId, it.quantity, tx);
      return true;
    });
  }

  /** Full refund of a prepaid order's captured payment through the existing refund flow (system actor). */
  async refundShipment(shipmentId: string, admin: AuthUser | null = null) {
    const s = await this.prisma.shipment.findUniqueOrThrow({ where: { id: shipmentId }, include: { order: true } });
    const reason = `RTO — parcel returned (AWB ${s.awb ?? "n/a"})`;
    // NutroPact Cash goes back to the wallet; online money goes to the wallet or (default) back through the gateway, only what is
    // still refundable (partial COD: only the advance was ever paid online). Idempotent: a second call finds nothing left.
    const settled = await this.payments.settleOrderRefund(s.orderId, { reason, actor: admin?.id ?? "shipping", refundOnline: true, onlineCapPaise: s.order.paymentMethod === "PARTIAL_COD" ? s.order.advanceAmountPaise : undefined });
    if (settled.onlineRefundRequiredPaise > 0) return this.payments.refund(s.orderId, { amount: settled.onlineRefundRequiredPaise / 100, reason }, admin);
    if (settled.walletReturnedPaise + settled.onlineToWalletPaise === 0) throw new ConflictException("Nothing left to refund on this order");
    return settled;
  }

  /** Admin "Override Courier": cancel the courier booking (best effort) and book again with the chosen courier. */
  async recreateWithCourier(shipmentId: string, providerId: string, courierCode: string, courierName: string) {
    const s = await this.prisma.shipment.findUniqueOrThrow({ where: { id: shipmentId } });
    if (s.awb && s.providerId) {
      try { await (await this.factory.getAnyProvider(s.providerId)).cancelShipment(s.awb); }
      catch (e) { this.logger.warn(`cancel of old booking failed (continuing): ${(e as Error).message}`); }
    }
    await this.prisma.shipment.update({ where: { id: shipmentId }, data: { providerId, courierCode, courierName, awb: null, labelUrl: null, providerShipmentId: null, trackingUrl: null, providerResponse: Prisma.DbNull } });
    await this.enqueue({ orderId: s.orderId, stage: "WALLET_CHECK", providerId, courierCode, courierName, rate: 0 });
  }
}
