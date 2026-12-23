import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { NdrStatus, OrderStatus, Prisma, PrismaClient, ShipmentStatus } from "@nutropact/database";
import { paginated, skipTake } from "../../common/dto/pagination.dto";
import type { AuthUser } from "../../common/types/auth-user";
import { toJson } from "../../common/utils/json.util";
import { ShippingAutomationService } from "./automation/shipping-automation.service";
import { parseZoneCsv } from "./zone-csv";
import { loadPartialConfig, parsePartial } from "../checkout/method-config";
import { PaymentMethodsService } from "../checkout/payment-methods.service";
import { CreatePackagingDto, CreateProviderDto, CreateZoneDto, ImportZonesDto, NdrQueryDto, OverrideCourierDto, ShipmentQueryDto, ShippingSettingsDto, SuggestBoxDto, UpdatePackagingDto, UpdateProviderDto, UpdateZoneDto } from "./dto/shipping.dto";
import { PackagingService } from "./packaging/packaging.service";
import { ProviderFactory } from "./providers/provider.factory";
import { PROVIDER_FIELDS } from "./shipping.constants";
import { ShippingSettingsService } from "./shipping-settings.service";

const ACTIVE: ShipmentStatus[] = ["VERIFIED", "PICKUP_SCHEDULED", "IN_TRANSIT", "OUT_FOR_DELIVERY", "NDR"];
const SHIPMENT_INCLUDE = {
  order: { select: { id: true, orderNumber: true, status: true, paymentMethod: true, paymentStatus: true, totalAmount: true, shippingAddress: true, guestEmail: true, customer: { select: { firstName: true, lastName: true, email: true, phone: true } }, items: { select: { name: true, quantity: true } } } },
  packaging: { select: { id: true, name: true } },
  provider: { select: { id: true, name: true, type: true } },
} satisfies Prisma.ShipmentInclude;

@Injectable()
export class ShippingService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly settings: ShippingSettingsService,
    private readonly factory: ProviderFactory,
    private readonly packaging: PackagingService,
    private readonly automation: ShippingAutomationService,
    private readonly paymentMethods: PaymentMethodsService,
  ) {}

  private audit(adminId: string | undefined, action: string, entity: string, entityId: string, after?: unknown) {
    return this.prisma.auditLog.create({ data: { adminUserId: adminId ?? null, action, entity, entityId, after: toJson(after ?? {}) } }).catch(() => undefined);
  }

  // ── stats ───────────────────────────────────────────────────────────────

  async stats() {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const week = new Date(Date.now() - 7 * 86_400_000);
    const [pendingVerification, inTransit, deliveredToday, ndrOpen, rtoThisWeek, unconfirmed, packagingRows] = await Promise.all([
      this.prisma.shipment.count({ where: { status: "PENDING_VERIFICATION" } }),
      this.prisma.shipment.count({ where: { status: { in: ["PICKUP_SCHEDULED", "IN_TRANSIT", "OUT_FOR_DELIVERY"] } } }),
      this.prisma.shipment.count({ where: { status: "DELIVERED", deliveredAt: { gte: today } } }),
      this.prisma.ndrRecord.count({ where: { status: NdrStatus.OPEN } }),
      this.prisma.shipment.count({ where: { status: { in: ["RTO_INITIATED", "RTO_DELIVERED"] }, updatedAt: { gte: week } } }),
      this.prisma.codConfirmation.count({ where: { status: "EXPIRED", order: { status: OrderStatus.PENDING } } }),
      this.prisma.packagingMaterial.findMany({ where: { isActive: true }, select: { stock: true, reorderLevel: true } }),
    ]);
    return { pendingVerification, inTransit, deliveredToday, ndrOpen, rtoThisWeek, unconfirmedCod: unconfirmed, lowStockPackaging: packagingRows.filter((p) => p.stock <= p.reorderLevel).length };
  }

  // ── settings ────────────────────────────────────────────────────────────

  /**
   * Partial COD and COD on/off live on the payment-method rows (Payments & Delivery); this endpoint reads and writes them there so
   * the Shipping page and checkout can never disagree. SLA / pickup / staff number stay plain shipping.* settings.
   */
  async getSettings() {
    const v = async (k: string) => this.settings.get(`shipping.${k}`);
    const rows = await this.prisma.paymentMethodConfig.findMany({ where: { code: { in: ["PARTIAL_COD", "COD"] } } });
    const partial = rows.find((r) => r.code === "PARTIAL_COD");
    const cfg = parsePartial(partial?.config);
    return {
      default_sla_days: Number(await v("default_sla_days")) || 7, pickup_pincode: await v("pickup_pincode"), staff_whatsapp: await v("staff_whatsapp"),
      partial_cod_enabled: !!partial?.isEnabled, partial_cod_type: cfg.advanceType === "PERCENT" ? "percentage" : "fixed",
      partial_cod_fixed_amount: cfg.advanceFlatPaise / 100, partial_cod_percentage: cfg.advancePercentBp / 100,
      partial_cod_label: partial?.description ?? "", cod_enabled: !!rows.find((r) => r.code === "COD")?.isEnabled,
    };
  }

  async updateSettings(dto: ShippingSettingsDto, admin: AuthUser) {
    const { partial_cod_enabled, partial_cod_type, partial_cod_fixed_amount, partial_cod_percentage, partial_cod_label, cod_enabled, ...plain } = dto;
    for (const [k, val] of Object.entries(plain)) if (val !== undefined) await this.settings.set(`shipping.${k}`, String(val));
    const config: Record<string, unknown> = {};
    if (partial_cod_type !== undefined) config["advanceType"] = partial_cod_type === "percentage" ? "PERCENT" : "FLAT";
    if (partial_cod_fixed_amount !== undefined) config["advanceFlatPaise"] = Math.round(partial_cod_fixed_amount * 100);
    if (partial_cod_percentage !== undefined) config["advancePercentBp"] = Math.round(partial_cod_percentage * 100);
    if (partial_cod_enabled !== undefined || partial_cod_label !== undefined || Object.keys(config).length) {
      await this.paymentMethods.update("PARTIAL_COD", { ...(partial_cod_enabled !== undefined ? { isEnabled: partial_cod_enabled } : {}), ...(partial_cod_label !== undefined ? { description: partial_cod_label } : {}), ...(Object.keys(config).length ? { config } : {}) }, admin.id);
    }
    if (cod_enabled !== undefined) await this.paymentMethods.update("COD", { isEnabled: cod_enabled }, admin.id);
    await this.audit(admin.id, "SHIPPING_SETTINGS", "Settings", "shipping", dto);
    return this.getSettings();
  }

  // ── providers ───────────────────────────────────────────────────────────

  async listProviders() {
    const rows = await this.prisma.shippingProvider.findMany({ orderBy: [{ priority: "asc" }, { createdAt: "asc" }], include: { _count: { select: { shipments: true } } } });
    return Promise.all(rows.map(async (p) => {
      const fields = await this.settings.maskedCredentials(p.id, p.type);
      return { ...p, configured: fields.filter((f) => f.key !== "webhook_secret" && f.key !== "channel_id" && f.key !== "cancel_url" && f.key !== "request_mapping" && f.key !== "client_id").every((f) => f.isSet) };
    }));
  }

  async getProvider(id: string) {
    const p = await this.prisma.shippingProvider.findUnique({ where: { id } });
    if (!p) throw new NotFoundException("Provider not found");
    return { ...p, credentials: await this.settings.maskedCredentials(id, p.type) };
  }

  async createProvider(dto: CreateProviderDto, admin: AuthUser) {
    if (await this.prisma.shippingProvider.findUnique({ where: { name: dto.name } })) throw new ConflictException("A provider with that name already exists");
    const p = await this.prisma.shippingProvider.create({ data: { name: dto.name, type: dto.type, priority: dto.priority ?? 0 } });
    await this.audit(admin.id, "SHIPPING_PROVIDER_CREATE", "ShippingProvider", p.id, { name: p.name, type: p.type });
    return p;
  }

  async updateProvider(id: string, dto: UpdateProviderDto, admin: AuthUser) {
    await this.getProvider(id);
    if (dto.name && (await this.prisma.shippingProvider.findFirst({ where: { name: dto.name, id: { not: id } } }))) throw new ConflictException("A provider with that name already exists");
    const p = await this.prisma.shippingProvider.update({ where: { id }, data: dto });
    await this.audit(admin.id, "SHIPPING_PROVIDER_UPDATE", "ShippingProvider", id, dto);
    return p;
  }

  async configureProvider(id: string, fields: Record<string, string>, admin: AuthUser) {
    const p = await this.prisma.shippingProvider.findUnique({ where: { id } });
    if (!p) throw new NotFoundException("Provider not found");
    const allowed = new Set(PROVIDER_FIELDS[p.type].map((f) => f.key));
    const unknown = Object.keys(fields).filter((k) => !allowed.has(k));
    if (unknown.length) throw new BadRequestException(`Unknown field(s) for ${p.type}: ${unknown.join(", ")}`);
    if (fields.request_mapping?.trim()) { try { JSON.parse(fields.request_mapping); } catch { throw new BadRequestException("request_mapping must be valid JSON"); } }
    for (const k of ["base_url", "serviceability_url", "create_shipment_url", "tracking_url", "cancel_url"]) {
      const v = fields[k]?.trim();
      if (v && !/^https?:\/\/[^\s]+$/i.test(v)) throw new BadRequestException(`${k} must be an http(s) URL`);
    }
    await this.settings.saveCredentials(id, p.type, fields);
    await this.audit(admin.id, "SHIPPING_PROVIDER_CONFIGURE", "ShippingProvider", id, { fields: Object.keys(fields).filter((k) => fields[k]?.trim()) }); // field names only, never values
    return { credentials: await this.settings.maskedCredentials(id, p.type) };
  }

  async testProvider(id: string) {
    await this.getProvider(id);
    const prov = await this.factory.getAnyProvider(id);
    if (!(await prov.isConfigured())) return { ok: false, message: "Provider credentials are not configured yet" };
    return prov.testConnection();
  }

  async setEnabled(id: string, enabled: boolean, admin: AuthUser) {
    await this.getProvider(id);
    if (enabled && !(await (await this.factory.getAnyProvider(id)).isConfigured())) throw new ConflictException("Configure the provider credentials before enabling it");
    const p = await this.prisma.shippingProvider.update({ where: { id }, data: { isEnabled: enabled } });
    await this.audit(admin.id, enabled ? "SHIPPING_PROVIDER_ENABLE" : "SHIPPING_PROVIDER_DISABLE", "ShippingProvider", id);
    return p;
  }

  async deleteProvider(id: string, admin: AuthUser) {
    await this.getProvider(id);
    if (await this.prisma.shipment.count({ where: { providerId: id } })) throw new ConflictException("This provider has shipments — disable it instead of deleting");
    await this.prisma.shippingProvider.delete({ where: { id } });
    await this.settings.deleteCredentials(id);
    await this.audit(admin.id, "SHIPPING_PROVIDER_DELETE", "ShippingProvider", id);
    return { id, deleted: true };
  }

  // ── packaging ───────────────────────────────────────────────────────────

  listPackaging() { return this.prisma.packagingMaterial.findMany({ orderBy: [{ isActive: "desc" }, { name: "asc" }] }); }

  async createPackaging(dto: CreatePackagingDto, admin: AuthUser) {
    const p = await this.prisma.packagingMaterial.create({ data: dto });
    await this.audit(admin.id, "PACKAGING_CREATE", "PackagingMaterial", p.id, dto);
    return p;
  }

  async updatePackaging(id: string, dto: UpdatePackagingDto, admin: AuthUser) {
    if (!(await this.prisma.packagingMaterial.findUnique({ where: { id }, select: { id: true } }))) throw new NotFoundException("Packaging not found");
    const p = await this.prisma.packagingMaterial.update({ where: { id }, data: dto });
    await this.audit(admin.id, "PACKAGING_UPDATE", "PackagingMaterial", id, dto);
    return p;
  }

  async adjustStock(id: string, adjustment: number, admin: AuthUser) {
    if (adjustment === 0) throw new BadRequestException("adjustment cannot be 0");
    // Atomic: a negative adjustment only applies if enough stock remains.
    const n = await this.prisma.packagingMaterial.updateMany({ where: { id, ...(adjustment < 0 ? { stock: { gte: -adjustment } } : {}) }, data: { stock: { increment: adjustment } } });
    if (n.count === 0) {
      if (!(await this.prisma.packagingMaterial.findUnique({ where: { id }, select: { id: true } }))) throw new NotFoundException("Packaging not found");
      throw new BadRequestException("Stock cannot go below zero");
    }
    await this.audit(admin.id, "PACKAGING_STOCK", "PackagingMaterial", id, { adjustment });
    return this.prisma.packagingMaterial.findUniqueOrThrow({ where: { id } });
  }

  async deletePackaging(id: string, admin: AuthUser) {
    if (!(await this.prisma.packagingMaterial.findUnique({ where: { id }, select: { id: true } }))) throw new NotFoundException("Packaging not found");
    if (await this.prisma.shipment.count({ where: { packagingId: id } })) { // history keeps the reference → deactivate instead
      const p = await this.prisma.packagingMaterial.update({ where: { id }, data: { isActive: false } });
      await this.audit(admin.id, "PACKAGING_DEACTIVATE", "PackagingMaterial", id);
      return { id, deleted: false, deactivated: true, packaging: p };
    }
    await this.prisma.packagingMaterial.delete({ where: { id } });
    await this.audit(admin.id, "PACKAGING_DELETE", "PackagingMaterial", id);
    return { id, deleted: true };
  }

  /** Which box would the packer choose for these products? (also the bin-packing test hook) */
  async suggestBox(dto: SuggestBoxDto) {
    const c = await this.packaging.findBestBox(dto.items);
    return { box: c.box, fits: c.fits, inStock: c.inStock, missingDimensions: c.missing, totalWeightGrams: c.box && !c.missing.length ? this.packaging.calculateTotalWeight(c.items, c.box) : null };
  }

  // ── zones ───────────────────────────────────────────────────────────────

  listZones() { return this.prisma.shippingZone.findMany({ orderBy: [{ priority: "desc" }, { name: "asc" }] }); }

  private checkZone(z: { pincodeFrom?: string | null; pincodeTo?: string | null; pincodes?: string[]; states?: string[] }) {
    const hasRange = !!z.pincodeFrom || !!z.pincodeTo;
    if (hasRange && (!z.pincodeFrom || !z.pincodeTo)) throw new BadRequestException("Give both pincodeFrom and pincodeTo, or neither");
    if (z.pincodeFrom && z.pincodeTo && z.pincodeFrom > z.pincodeTo) throw new BadRequestException("pincodeFrom must be ≤ pincodeTo");
    if (!hasRange && !z.pincodes?.length && !z.states?.length) throw new BadRequestException("A zone needs a pincode range, explicit pincodes or states");
  }

  async createZone(dto: CreateZoneDto, admin: AuthUser) {
    this.checkZone(dto);
    const z = await this.prisma.shippingZone.create({ data: { ...dto, pincodes: [...new Set(dto.pincodes ?? [])] } });
    await this.audit(admin.id, "ZONE_CREATE", "ShippingZone", z.id, { ...dto, pincodes: dto.pincodes?.length ?? 0 });
    return z;
  }

  async updateZone(id: string, dto: UpdateZoneDto, admin: AuthUser) {
    const z = await this.prisma.shippingZone.findUnique({ where: { id } });
    if (!z) throw new NotFoundException("Zone not found");
    this.checkZone({
      pincodeFrom: dto.pincodeFrom !== undefined ? dto.pincodeFrom : z.pincodeFrom, pincodeTo: dto.pincodeTo !== undefined ? dto.pincodeTo : z.pincodeTo,
      pincodes: dto.pincodes ?? z.pincodes, states: dto.states ?? z.states,
    });
    const u = await this.prisma.shippingZone.update({ where: { id }, data: { ...dto, ...(dto.pincodes ? { pincodes: [...new Set(dto.pincodes)] } : {}) } });
    await this.audit(admin.id, "ZONE_UPDATE", "ShippingZone", id, { ...dto, pincodes: dto.pincodes?.length });
    return u;
  }

  /** CSV import: upsert by zone name. Dry run validates and reports what would change without writing. */
  async importZones(dto: ImportZonesDto, admin: AuthUser) {
    const { rows, errors } = parseZoneCsv(dto.csv);
    const existing = new Map((await this.prisma.shippingZone.findMany({ select: { id: true, name: true } })).map((z) => [z.name.toLowerCase(), z.id]));
    const preview = rows.map((r) => ({ name: r.name, action: existing.has(r.name.toLowerCase()) ? "update" : "create", pincodes: r.pincodes.length, states: r.states, standardChargePaise: r.standardChargePaise, codAvailable: r.codAvailable }));
    if (dto.dryRun || errors.length) return { dryRun: !!dto.dryRun, applied: false, created: 0, updated: 0, errors, preview };
    let created = 0; let updated = 0;
    await this.prisma.$transaction(async (tx) => {
      for (const r of rows) {
        const id = existing.get(r.name.toLowerCase());
        const data = { ...r, pincodeFrom: null, pincodeTo: null, isActive: true };
        if (id) { await tx.shippingZone.update({ where: { id }, data }); updated++; }
        else { await tx.shippingZone.create({ data }); created++; }
      }
    });
    await this.audit(admin.id, "ZONE_IMPORT", "ShippingZone", "csv", { created, updated });
    return { dryRun: false, applied: true, created, updated, errors, preview };
  }

  async deleteZone(id: string, admin: AuthUser) {
    if (!(await this.prisma.shippingZone.findUnique({ where: { id }, select: { id: true } }))) throw new NotFoundException("Zone not found");
    await this.prisma.shippingZone.delete({ where: { id } });
    await this.audit(admin.id, "ZONE_DELETE", "ShippingZone", id);
    return { id, deleted: true };
  }

  /** SLA lookup used by the pipeline (and tests). */
  slaLookup(pincode: string) { return this.automation.slaFor(pincode); }

  // ── shipments ───────────────────────────────────────────────────────────

  async listShipments(q: ShipmentQueryDto) {
    const where: Prisma.ShipmentWhereInput = q.status ? { status: q.status } : {};
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.shipment.findMany({ where, orderBy: { createdAt: "desc" }, ...skipTake(q), include: SHIPMENT_INCLUDE }),
      this.prisma.shipment.count({ where }),
    ]);
    return paginated(rows, total, q);
  }

  verificationQueue() {
    return this.prisma.shipment.findMany({ where: { status: "PENDING_VERIFICATION" }, orderBy: { createdAt: "asc" }, take: 200, include: SHIPMENT_INCLUDE });
  }

  async activeShipments(status?: ShipmentStatus) {
    const rows = await this.prisma.shipment.findMany({
      where: { status: status ? status : { in: ACTIVE } }, orderBy: { updatedAt: "desc" }, take: 300,
      include: { ...SHIPMENT_INCLUDE, trackingEvents: { orderBy: { timestamp: "desc" }, take: 30 } },
    });
    return rows.map(({ trackingEvents, ...s }) => ({ ...s, lastUpdate: trackingEvents[0]?.timestamp ?? s.updatedAt, trackingEvents }));
  }

  private async shipmentOrThrow(id: string) {
    const s = await this.prisma.shipment.findUnique({ where: { id }, include: { order: { select: { status: true } } } });
    if (!s) throw new NotFoundException("Shipment not found");
    return s;
  }

  async verify(id: string, admin: AuthUser) {
    const s = await this.shipmentOrThrow(id);
    if (!s.awb) throw new ConflictException("This shipment has no AWB yet — assign a courier first (Override Courier) or wait for automation");
    const n = await this.prisma.shipment.updateMany({ where: { id, status: "PENDING_VERIFICATION" }, data: { status: "VERIFIED", verifiedAt: new Date(), verifiedBy: admin.id } });
    if (!n.count) throw new ConflictException(`Shipment is ${s.status}; only PENDING_VERIFICATION shipments can be verified`);
    await this.prisma.order.updateMany({ where: { id: s.orderId, status: OrderStatus.CONFIRMED }, data: { status: OrderStatus.PROCESSING } });
    await this.audit(admin.id, "SHIPMENT_VERIFY", "Shipment", id);
    return this.prisma.shipment.findUniqueOrThrow({ where: { id }, include: SHIPMENT_INCLUDE });
  }

  async handToCourier(id: string, admin: AuthUser) {
    const s = await this.shipmentOrThrow(id);
    const n = await this.prisma.shipment.updateMany({ where: { id, status: "VERIFIED" }, data: { status: "PICKUP_SCHEDULED", handedToCourierAt: new Date() } });
    if (!n.count) throw new ConflictException(`Shipment is ${s.status}; only VERIFIED shipments can be handed to the courier`);
    await this.audit(admin.id, "SHIPMENT_HANDOFF", "Shipment", id);
    return this.prisma.shipment.findUniqueOrThrow({ where: { id }, include: SHIPMENT_INCLUDE });
  }

  async markDelivered(id: string, admin: AuthUser) {
    const s = await this.shipmentOrThrow(id);
    if (["DELIVERED", "RTO_DELIVERED", "CANCELLED"].includes(s.status)) throw new ConflictException(`Shipment is already ${s.status}`);
    await this.automation.markDelivered(id, admin.id);
    await this.audit(admin.id, "SHIPMENT_DELIVERED", "Shipment", id);
    return this.prisma.shipment.findUniqueOrThrow({ where: { id }, include: SHIPMENT_INCLUDE });
  }

  async flagManual(id: string, admin: AuthUser) {
    await this.shipmentOrThrow(id);
    const s = await this.prisma.shipment.update({ where: { id }, data: { needsManualPackaging: true }, include: SHIPMENT_INCLUDE });
    await this.audit(admin.id, "SHIPMENT_FLAG_MANUAL", "Shipment", id);
    return s;
  }

  async overrideCourier(id: string, dto: OverrideCourierDto, admin: AuthUser) {
    const s = await this.shipmentOrThrow(id);
    if (s.status !== "PENDING_VERIFICATION") throw new ConflictException("The courier can only be changed before verification");
    const providerId = dto.providerId ?? s.providerId;
    if (!providerId) { // no provider booked yet: just record the choice for staff
      await this.prisma.shipment.update({ where: { id }, data: { courierCode: dto.courierCode, courierName: dto.courierName } });
    } else {
      if (!(await this.prisma.shippingProvider.findFirst({ where: { id: providerId, isEnabled: true }, select: { id: true } }))) throw new ConflictException("That provider is not enabled");
      await this.automation.recreateWithCourier(id, providerId, dto.courierCode, dto.courierName); // async: books again in the background
    }
    await this.audit(admin.id, "SHIPMENT_OVERRIDE_COURIER", "Shipment", id, dto);
    return this.prisma.shipment.findUniqueOrThrow({ where: { id }, include: SHIPMENT_INCLUDE });
  }

  // ── NDR / RTO / unconfirmed ─────────────────────────────────────────────

  listNdr(q: NdrQueryDto) {
    return this.prisma.ndrRecord.findMany({
      where: { status: (q.status as NdrStatus | undefined) ?? NdrStatus.OPEN }, orderBy: { createdAt: "asc" }, take: 200,
      include: { shipment: { select: { id: true, awb: true, courierName: true, trackingUrl: true, order: { select: { id: true, orderNumber: true, shippingAddress: true, customer: { select: { firstName: true, lastName: true, phone: true } } } } } } },
    });
  }

  async ndrReattempt(id: string, admin: AuthUser) {
    if (!(await this.automation.requestReattempt(id, admin.id))) throw new ConflictException("This NDR is no longer open");
    await this.audit(admin.id, "NDR_REATTEMPT", "NdrRecord", id);
    return this.prisma.ndrRecord.findUniqueOrThrow({ where: { id } });
  }

  async ndrRto(id: string, admin: AuthUser) {
    if (!(await this.automation.markNdrRto(id, admin.id))) throw new ConflictException("This NDR is no longer open");
    await this.audit(admin.id, "NDR_RTO", "NdrRecord", id);
    return this.prisma.ndrRecord.findUniqueOrThrow({ where: { id } });
  }

  async listRto() {
    const rows = await this.prisma.shipment.findMany({
      where: { status: { in: ["RTO_INITIATED", "RTO_DELIVERED"] } }, orderBy: { updatedAt: "desc" }, take: 200,
      include: { ...SHIPMENT_INCLUDE, order: { select: { ...SHIPMENT_INCLUDE.order.select, refunds: { select: { id: true, amount: true, status: true } } } } },
    });
    return rows.map((s) => ({ ...s, restocked: !!s.restockedAt, refundable: s.order.paymentMethod === "PREPAID" && s.order.paymentStatus === "PAID" }));
  }

  async rtoRestock(shipmentId: string, admin: AuthUser) {
    const s = await this.shipmentOrThrow(shipmentId);
    if (s.status !== "RTO_DELIVERED" && s.status !== "RTO_INITIATED") throw new ConflictException("Shipment is not in RTO");
    if (!(await this.automation.restockShipment(shipmentId))) throw new ConflictException("Stock was already restocked for this shipment");
    await this.audit(admin.id, "RTO_RESTOCK", "Shipment", shipmentId);
    return { shipmentId, restocked: true };
  }

  async rtoRefund(shipmentId: string, admin: AuthUser) {
    const s = await this.prisma.shipment.findUnique({ where: { id: shipmentId }, include: { order: { select: { paymentMethod: true, paymentStatus: true } } } });
    if (!s) throw new NotFoundException("Shipment not found");
    if (s.status !== "RTO_DELIVERED" && s.status !== "RTO_INITIATED") throw new ConflictException("Shipment is not in RTO");
    const prepaidPaid = (s.order.paymentMethod === "PREPAID" || s.order.paymentMethod === "WALLET") && s.order.paymentStatus === "PAID";
    const partialPaid = s.order.paymentMethod === "PARTIAL_COD" && s.order.paymentStatus === "PARTIALLY_PAID";
    if (!prepaidPaid && !partialPaid) throw new ConflictException("Only paid prepaid orders, or partial-COD orders with a paid advance, can be refunded here");
    if (partialPaid && (await loadPartialConfig(this.prisma)).refundAdvanceOnRto !== "REFUND") {
      throw new ConflictException("The partial-COD advance is kept on RTO (Payments & Delivery → Partial COD → refund policy)");
    }
    return this.automation.refundShipment(shipmentId, admin);
  }

  async listUnconfirmed() {
    const rows = await this.prisma.codConfirmation.findMany({
      where: { status: { in: ["EXPIRED", "REJECTED"] } }, orderBy: { updatedAt: "desc" }, take: 200,
      include: { order: { select: { id: true, orderNumber: true, status: true, totalAmount: true, createdAt: true, shippingAddress: true, guestPhone: true, customer: { select: { firstName: true, lastName: true, phone: true } } } } },
    });
    return rows.map((c) => ({ ...c, actionable: c.order.status === OrderStatus.PENDING }));
  }

  async manuallyConfirm(orderId: string, admin: AuthUser) {
    if (!(await this.automation.confirmCod(orderId, admin.id))) throw new ConflictException("This order is not awaiting COD confirmation");
    await this.audit(admin.id, "COD_MANUAL_CONFIRM", "Order", orderId);
    return { orderId, confirmed: true };
  }

  async cancelUnconfirmed(orderId: string, admin: AuthUser) {
    if (!(await this.automation.rejectCod(orderId, admin.id))) throw new ConflictException("This order is not awaiting COD confirmation");
    await this.audit(admin.id, "COD_CANCEL", "Order", orderId);
    return { orderId, cancelled: true };
  }
}
