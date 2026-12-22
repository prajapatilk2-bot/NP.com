import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { ADMIN_ONLY, ADMIN_READ, ADMIN_WRITE } from "../../common/constants/roles";
import { ApiDoc } from "../../common/decorators/api-doc.decorator";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Public } from "../../common/decorators/public.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { IdParamDto } from "../../common/dto/id-param.dto";
import type { AuthUser } from "../../common/types/auth-user";
import { ConfigureProviderDto, CreatePackagingDto, CreateProviderDto, CreateZoneDto, ImportZonesDto, NdrQueryDto, OrderIdParamDto, OverrideCourierDto, PartialCodConfigQueryDto, ShipmentIdParamDto, ShipmentQueryDto, ShippingSettingsDto, StockAdjustDto, SuggestBoxDto, UpdatePackagingDto, UpdateProviderDto, UpdateZoneDto, ZoneLookupDto } from "./dto/shipping.dto";
import { ShippingService } from "./shipping.service";
import { ShippingSettingsService } from "./shipping-settings.service";
import { ShipmentStatus } from "@nutropact/database";
import { IsEnum, IsOptional } from "class-validator";

class ActiveQueryDto { @IsOptional() @IsEnum(ShipmentStatus) status?: ShipmentStatus; }

/** Public: what the checkout needs to render the partial-COD option. */
@ApiTags("Shipping")
@Controller("shipping")
export class ShippingPublicController {
  constructor(private readonly settings: ShippingSettingsService) {}

  @Public() @Get("partial-cod-config")
  @ApiDoc("Partial COD configuration for checkout", { description: "{ enabled, type, amount, label, codEnabled } — pass ?amount=<cart total> for percentage mode" })
  async config(@Query() q: PartialCodConfigQueryDto) {
    const { enabled, type, amount, label, codEnabled } = await this.settings.partialCodConfig(q.amount);
    return { enabled, type, amount, label, codEnabled };
  }
}

@ApiTags("Admin / Shipping")
@ApiBearerAuth()
@Roles(...ADMIN_READ)
@Controller("admin/shipping")
export class ShippingController {
  constructor(private readonly shipping: ShippingService) {}

  @Get("stats") @ApiDoc("Dashboard counters", { errors: [401, 403] })
  stats() { return this.shipping.stats(); }

  @Get("settings") @ApiDoc("Shipping settings (SLA default, pickup pincode, partial COD, staff alerts number)", { errors: [401, 403] })
  settings() { return this.shipping.getSettings(); }
  @Roles(...ADMIN_ONLY) @Patch("settings") @ApiDoc("Update shipping settings", { errors: [400, 401, 403] })
  updateSettings(@Body() dto: ShippingSettingsDto, @CurrentUser() a: AuthUser) { return this.shipping.updateSettings(dto, a); }

  // providers
  @Get("providers") @ApiDoc("List providers", { errors: [401, 403] })
  providers() { return this.shipping.listProviders(); }
  @Roles(...ADMIN_ONLY) @Post("providers") @ApiDoc("Add a provider", { status: 201, errors: [400, 401, 403, 409] })
  createProvider(@Body() dto: CreateProviderDto, @CurrentUser() a: AuthUser) { return this.shipping.createProvider(dto, a); }
  @Get("providers/:id") @ApiDoc("Provider with masked credentials (never plain text)", { errors: [401, 403, 404] })
  provider(@Param() { id }: IdParamDto) { return this.shipping.getProvider(id); }
  @Roles(...ADMIN_ONLY) @Patch("providers/:id") @ApiDoc("Rename / reprioritise", { errors: [400, 401, 403, 404, 409] })
  updateProvider(@Param() { id }: IdParamDto, @Body() dto: UpdateProviderDto, @CurrentUser() a: AuthUser) { return this.shipping.updateProvider(id, dto, a); }
  @Roles(...ADMIN_ONLY) @Post("providers/:id/configure") @HttpCode(200) @ApiDoc("Save credentials to Settings (write-only; blank = unchanged)", { errors: [400, 401, 403, 404] })
  configure(@Param() { id }: IdParamDto, @Body() dto: ConfigureProviderDto, @CurrentUser() a: AuthUser) { return this.shipping.configureProvider(id, dto.fields, a); }
  @Roles(...ADMIN_ONLY) @Post("providers/:id/test") @HttpCode(200) @ApiDoc("Test the connection → { ok, message }", { errors: [401, 403, 404] })
  test(@Param() { id }: IdParamDto) { return this.shipping.testProvider(id); }
  @Roles(...ADMIN_ONLY) @Patch("providers/:id/enable") @ApiDoc("Enable (requires credentials)", { errors: [401, 403, 404, 409] })
  enable(@Param() { id }: IdParamDto, @CurrentUser() a: AuthUser) { return this.shipping.setEnabled(id, true, a); }
  @Roles(...ADMIN_ONLY) @Patch("providers/:id/disable") @ApiDoc("Disable", { errors: [401, 403, 404] })
  disable(@Param() { id }: IdParamDto, @CurrentUser() a: AuthUser) { return this.shipping.setEnabled(id, false, a); }
  @Roles(...ADMIN_ONLY) @Delete("providers/:id") @ApiDoc("Delete (only when it has no shipments)", { errors: [401, 403, 404, 409] })
  deleteProvider(@Param() { id }: IdParamDto, @CurrentUser() a: AuthUser) { return this.shipping.deleteProvider(id, a); }

  // packaging
  @Get("packaging") @ApiDoc("List packaging materials", { errors: [401, 403] })
  packaging() { return this.shipping.listPackaging(); }
  @Roles(...ADMIN_WRITE) @Post("packaging") @ApiDoc("Add packaging", { status: 201, errors: [400, 401, 403] })
  createPackaging(@Body() dto: CreatePackagingDto, @CurrentUser() a: AuthUser) { return this.shipping.createPackaging(dto, a); }
  @Roles(...ADMIN_WRITE) @Post("packaging/suggest") @HttpCode(200) @ApiDoc("Bin-packing preview: which box for these products?", { errors: [400, 401, 403] })
  suggest(@Body() dto: SuggestBoxDto) { return this.shipping.suggestBox(dto); }
  @Roles(...ADMIN_WRITE) @Patch("packaging/:id") @ApiDoc("Update packaging", { errors: [400, 401, 403, 404] })
  updatePackaging(@Param() { id }: IdParamDto, @Body() dto: UpdatePackagingDto, @CurrentUser() a: AuthUser) { return this.shipping.updatePackaging(id, dto, a); }
  @Roles(...ADMIN_WRITE) @Delete("packaging/:id") @ApiDoc("Delete (deactivates if referenced by shipments)", { errors: [401, 403, 404] })
  deletePackaging(@Param() { id }: IdParamDto, @CurrentUser() a: AuthUser) { return this.shipping.deletePackaging(id, a); }
  @Roles(...ADMIN_WRITE) @Patch("packaging/:id/stock") @ApiDoc("Adjust stock by +/- N", { errors: [400, 401, 403, 404] })
  stock(@Param() { id }: IdParamDto, @Body() dto: StockAdjustDto, @CurrentUser() a: AuthUser) { return this.shipping.adjustStock(id, dto.adjustment, a); }

  // zones
  @Get("zones") @ApiDoc("List zones", { errors: [401, 403] })
  zones() { return this.shipping.listZones(); }
  @Get("zones/sla") @ApiDoc("SLA days for a pincode (zone or default)", { errors: [400, 401, 403] })
  sla(@Query() q: ZoneLookupDto) { return this.shipping.slaLookup(q.pincode); }
  @Roles(...ADMIN_WRITE) @Post("zones/import") @HttpCode(200) @ApiDoc("Import zones from CSV (upsert by name); dryRun reports without writing", { errors: [400, 401, 403] })
  importZones(@Body() dto: ImportZonesDto, @CurrentUser() admin: AuthUser) { return this.shipping.importZones(dto, admin); }
  @Roles(...ADMIN_WRITE) @Post("zones") @ApiDoc("Add zone", { status: 201, errors: [400, 401, 403] })
  createZone(@Body() dto: CreateZoneDto, @CurrentUser() a: AuthUser) { return this.shipping.createZone(dto, a); }
  @Roles(...ADMIN_WRITE) @Patch("zones/:id") @ApiDoc("Update zone", { errors: [400, 401, 403, 404] })
  updateZone(@Param() { id }: IdParamDto, @Body() dto: UpdateZoneDto, @CurrentUser() a: AuthUser) { return this.shipping.updateZone(id, dto, a); }
  @Roles(...ADMIN_WRITE) @Delete("zones/:id") @ApiDoc("Delete zone", { errors: [401, 403, 404] })
  deleteZone(@Param() { id }: IdParamDto, @CurrentUser() a: AuthUser) { return this.shipping.deleteZone(id, a); }

  // shipments (static paths before :id)
  @Get("shipments") @ApiDoc("All shipments (paginated, ?status=)", { errors: [401, 403] })
  shipments(@Query() q: ShipmentQueryDto) { return this.shipping.listShipments(q); }
  @Get("shipments/verification-queue") @ApiDoc("Shipments awaiting staff verification", { errors: [401, 403] })
  verificationQueue() { return this.shipping.verificationQueue(); }
  @Get("shipments/active") @ApiDoc("Active shipments with tracking timeline (?status=)", { errors: [401, 403] })
  active(@Query() q: ActiveQueryDto) { return this.shipping.activeShipments(q.status); }
  @Roles(...ADMIN_WRITE) @Patch("shipments/:id/verify") @ApiDoc("Verify & approve → VERIFIED", { errors: [401, 403, 404, 409] })
  verify(@Param() { id }: IdParamDto, @CurrentUser() a: AuthUser) { return this.shipping.verify(id, a); }
  @Roles(...ADMIN_WRITE) @Patch("shipments/:id/hand-to-courier") @ApiDoc("VERIFIED → PICKUP_SCHEDULED", { errors: [401, 403, 404, 409] })
  hand(@Param() { id }: IdParamDto, @CurrentUser() a: AuthUser) { return this.shipping.handToCourier(id, a); }
  @Roles(...ADMIN_WRITE) @Patch("shipments/:id/delivered") @ApiDoc("Manually mark delivered", { errors: [401, 403, 404, 409] })
  delivered(@Param() { id }: IdParamDto, @CurrentUser() a: AuthUser) { return this.shipping.markDelivered(id, a); }
  @Roles(...ADMIN_WRITE) @Patch("shipments/:id/flag-manual") @ApiDoc("Flag for manual packaging", { errors: [401, 403, 404] })
  flag(@Param() { id }: IdParamDto, @CurrentUser() a: AuthUser) { return this.shipping.flagManual(id, a); }
  @Roles(...ADMIN_WRITE) @Patch("shipments/:id/override-courier") @ApiDoc("Change courier (re-books with the chosen courier)", { errors: [400, 401, 403, 404, 409] })
  override(@Param() { id }: IdParamDto, @Body() dto: OverrideCourierDto, @CurrentUser() a: AuthUser) { return this.shipping.overrideCourier(id, dto, a); }

  // NDR / RTO / unconfirmed
  @Get("ndr") @ApiDoc("Open NDR records (?status=)", { errors: [401, 403] })
  ndr(@Query() q: NdrQueryDto) { return this.shipping.listNdr(q); }
  @Roles(...ADMIN_WRITE) @Post("ndr/:id/reattempt") @HttpCode(200) @ApiDoc("Request courier re-attempt", { errors: [401, 403, 404, 409] })
  reattempt(@Param() { id }: IdParamDto, @CurrentUser() a: AuthUser) { return this.shipping.ndrReattempt(id, a); }
  @Roles(...ADMIN_WRITE) @Post("ndr/:id/rto") @HttpCode(200) @ApiDoc("Return to origin", { errors: [401, 403, 404, 409] })
  rto(@Param() { id }: IdParamDto, @CurrentUser() a: AuthUser) { return this.shipping.ndrRto(id, a); }

  @Get("rto") @ApiDoc("RTO shipments", { errors: [401, 403] })
  rtoList() { return this.shipping.listRto(); }
  @Roles(...ADMIN_WRITE) @Post("rto/:shipmentId/restock") @HttpCode(200) @ApiDoc("Mark stock restocked (idempotent)", { errors: [401, 403, 404, 409] })
  restock(@Param() { shipmentId }: ShipmentIdParamDto, @CurrentUser() a: AuthUser) { return this.shipping.rtoRestock(shipmentId, a); }
  @Roles(...ADMIN_ONLY) @Post("rto/:shipmentId/refund") @HttpCode(200) @ApiDoc("Refund the prepaid payment of an RTO order", { errors: [401, 403, 404, 409, 502, 503] })
  refund(@Param() { shipmentId }: ShipmentIdParamDto, @CurrentUser() a: AuthUser) { return this.shipping.rtoRefund(shipmentId, a); }

  @Get("unconfirmed") @ApiDoc("COD orders whose confirmation expired / was rejected", { errors: [401, 403] })
  unconfirmed() { return this.shipping.listUnconfirmed(); }
  @Roles(...ADMIN_WRITE) @Post("unconfirmed/:orderId/manually-confirm") @HttpCode(200) @ApiDoc("Confirm a COD order by hand", { errors: [401, 403, 409] })
  confirm(@Param() { orderId }: OrderIdParamDto, @CurrentUser() a: AuthUser) { return this.shipping.manuallyConfirm(orderId, a); }
  @Roles(...ADMIN_WRITE) @Post("unconfirmed/:orderId/cancel") @HttpCode(200) @ApiDoc("Cancel an unconfirmed COD order", { errors: [401, 403, 409] })
  cancel(@Param() { orderId }: OrderIdParamDto, @CurrentUser() a: AuthUser) { return this.shipping.cancelUnconfirmed(orderId, a); }
}
