import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { ADMIN_READ, ADMIN_WRITE } from "../../common/constants/roles";
import { ApiDoc } from "../../common/decorators/api-doc.decorator";
import { Public } from "../../common/decorators/public.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { IdParamDto } from "../../common/dto/id-param.dto";
import { AutoDiscountsService } from "./auto-discounts/auto-discounts.service";
import { BogoService } from "./bogo/bogo.service";
import { BundlesService } from "./bundles/bundles.service";
import { FlashSalesService } from "./flash-sales/flash-sales.service";
import { CreateAutoDiscountDto, CreateBogoDto, CreateBundleDto, CreateFlashSaleDto, PromoQueryDto, UpdateAutoDiscountDto, UpdateBogoDto, UpdateBundleDto, UpdateFlashSaleDto } from "./promotions.dto";

/** PUBLIC (rate-limited by the global guard): what the storefront needs to show sale badges, BOGO messaging and bundles. */
@ApiTags("Promotions")
@Controller("promotions")
export class PublicPromotionsController {
  constructor(private readonly flash: FlashSalesService, private readonly bogo: BogoService, private readonly bundles: BundlesService) {}

  @Public() @Get("active-flash-sales")
  @ApiDoc("Currently active flash sales (category scopes expanded to product ids)", { description: "[{ id, name, discountType, discountValue, startsAt, endsAt, wholeCatalogue, productIds }]" })
  activeFlashSales() { return this.flash.activePublic(); }

  @Public() @Get("active-bogo")
  @ApiDoc("Currently active BOGO offers")
  activeBogo() { return this.bogo.activePublic(); }

  @Public() @Get("bundles")
  @ApiDoc("Active bundles with items, MRP, savings and stock")
  listBundles() { return this.bundles.listPublic(); }

  @Public() @Get("bundles/:slug")
  @ApiDoc("One active bundle by slug", { errors: [404] })
  getBundle(@Param("slug") slug: string) { return this.bundles.getPublic(slug); }
}

@ApiTags("Admin / Promotions / Flash sales")
@ApiBearerAuth()
@Roles(...ADMIN_READ)
@Controller("admin/promotions/flash-sales")
export class AdminFlashSalesController {
  constructor(private readonly svc: FlashSalesService) {}
  @Get() @ApiDoc("List flash sales (filter: status=active|upcoming|ended|inactive)", { errors: [401, 403] }) list(@Query() q: PromoQueryDto) { return this.svc.list(q); }
  @Get(":id") @ApiDoc("Get a flash sale", { errors: [401, 403, 404] }) get(@Param() { id }: IdParamDto) { return this.svc.get(id); }
  @Roles(...ADMIN_WRITE) @Post() @ApiDoc("Create a flash sale", { status: 201, errors: [400, 401, 403] }) create(@Body() dto: CreateFlashSaleDto) { return this.svc.create(dto); }
  @Roles(...ADMIN_WRITE) @Patch(":id") @ApiDoc("Update a flash sale", { errors: [400, 401, 403, 404] }) update(@Param() { id }: IdParamDto, @Body() dto: UpdateFlashSaleDto) { return this.svc.update(id, dto); }
  @Roles(...ADMIN_WRITE) @Delete(":id") @ApiDoc("Soft-delete a flash sale (isActive=false + deletedAt)", { errors: [401, 403, 404] }) remove(@Param() { id }: IdParamDto) { return this.svc.remove(id); }
}

@ApiTags("Admin / Promotions / BOGO")
@ApiBearerAuth()
@Roles(...ADMIN_READ)
@Controller("admin/promotions/bogo")
export class AdminBogoController {
  constructor(private readonly svc: BogoService) {}
  @Get() @ApiDoc("List BOGO offers", { errors: [401, 403] }) list(@Query() q: PromoQueryDto) { return this.svc.list(q); }
  @Get(":id") @ApiDoc("Get a BOGO offer", { errors: [401, 403, 404] }) get(@Param() { id }: IdParamDto) { return this.svc.get(id); }
  @Roles(...ADMIN_WRITE) @Post() @ApiDoc("Create a BOGO offer", { status: 201, errors: [400, 401, 403] }) create(@Body() dto: CreateBogoDto) { return this.svc.create(dto); }
  @Roles(...ADMIN_WRITE) @Patch(":id") @ApiDoc("Update a BOGO offer", { errors: [400, 401, 403, 404] }) update(@Param() { id }: IdParamDto, @Body() dto: UpdateBogoDto) { return this.svc.update(id, dto); }
  @Roles(...ADMIN_WRITE) @Delete(":id") @ApiDoc("Soft-delete a BOGO offer", { errors: [401, 403, 404] }) remove(@Param() { id }: IdParamDto) { return this.svc.remove(id); }
}

@ApiTags("Admin / Promotions / Bundles")
@ApiBearerAuth()
@Roles(...ADMIN_READ)
@Controller("admin/promotions/bundles")
export class AdminBundlesController {
  constructor(private readonly svc: BundlesService) {}
  @Get() @ApiDoc("List bundles", { errors: [401, 403] }) list(@Query() q: PromoQueryDto) { return this.svc.list(q); }
  @Get(":id") @ApiDoc("Get a bundle with items", { errors: [401, 403, 404] }) get(@Param() { id }: IdParamDto) { return this.svc.get(id); }
  @Roles(...ADMIN_WRITE) @Post() @ApiDoc("Create a bundle", { status: 201, errors: [400, 401, 403] }) create(@Body() dto: CreateBundleDto) { return this.svc.create(dto); }
  @Roles(...ADMIN_WRITE) @Patch(":id") @ApiDoc("Update a bundle (items are replaced when provided)", { errors: [400, 401, 403, 404, 409] }) update(@Param() { id }: IdParamDto, @Body() dto: UpdateBundleDto) { return this.svc.update(id, dto); }
  @Roles(...ADMIN_WRITE) @Delete(":id") @ApiDoc("Delete a bundle", { errors: [401, 403, 404] }) remove(@Param() { id }: IdParamDto) { return this.svc.remove(id); }
}

@ApiTags("Admin / Promotions / Auto-discounts")
@ApiBearerAuth()
@Roles(...ADMIN_READ)
@Controller("admin/promotions/auto-discounts")
export class AdminAutoDiscountsController {
  constructor(private readonly svc: AutoDiscountsService) {}
  @Get() @ApiDoc("List auto-discounts", { errors: [401, 403] }) list(@Query() q: PromoQueryDto) { return this.svc.list(q); }
  @Get(":id") @ApiDoc("Get an auto-discount", { errors: [401, 403, 404] }) get(@Param() { id }: IdParamDto) { return this.svc.get(id); }
  @Roles(...ADMIN_WRITE) @Post() @ApiDoc("Create an auto-discount", { status: 201, errors: [400, 401, 403] }) create(@Body() dto: CreateAutoDiscountDto) { return this.svc.create(dto); }
  @Roles(...ADMIN_WRITE) @Patch(":id") @ApiDoc("Update an auto-discount", { errors: [400, 401, 403, 404] }) update(@Param() { id }: IdParamDto, @Body() dto: UpdateAutoDiscountDto) { return this.svc.update(id, dto); }
  @Roles(...ADMIN_WRITE) @Delete(":id") @ApiDoc("Soft-delete an auto-discount", { errors: [401, 403, 404] }) remove(@Param() { id }: IdParamDto) { return this.svc.remove(id); }
}
