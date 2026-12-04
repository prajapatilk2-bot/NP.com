import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { ADMIN_READ, ADMIN_WRITE } from "../../common/constants/roles";
import { ApiDoc } from "../../common/decorators/api-doc.decorator";
import { OptionalCustomer } from "../../common/decorators/current-user.decorator";
import { Public } from "../../common/decorators/public.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { IdParamDto } from "../../common/dto/id-param.dto";
import { PaginationDto } from "../../common/dto/pagination.dto";
import type { AuthUser } from "../../common/types/auth-user";
import { CouponsService } from "./coupons.service";
import { CouponQueryDto, CreateCouponDto, UpdateCouponDto, ValidateCouponDto } from "./dto/coupon.dto";

@ApiTags("Coupons")
@Controller()
export class CouponsController {
  constructor(private readonly coupons: CouponsService) {}

  @Public() @Post("coupons/validate")
  @ApiDoc("Validate a coupon code against an order amount", { description: "{ valid, discountAmount, message }", errors: [400] })
  validate(@Body() dto: ValidateCouponDto, @OptionalCustomer() user?: AuthUser) {
    return this.coupons.validate(dto, user?.id);
  }
}

@ApiTags("Admin / Coupons")
@ApiBearerAuth()
@Roles(...ADMIN_READ)
@Controller("admin/coupons")
export class AdminCouponsController {
  constructor(private readonly coupons: CouponsService) {}

  @Get()
  @ApiDoc("List coupons", { errors: [401, 403] })
  list(@Query() q: CouponQueryDto) {
    return this.coupons.list(q);
  }

  @Roles(...ADMIN_WRITE) @Post()
  @ApiDoc("Create a coupon", { status: 201, errors: [400, 401, 403, 409] })
  create(@Body() dto: CreateCouponDto) {
    return this.coupons.create(dto);
  }

  @Roles(...ADMIN_WRITE) @Patch(":id")
  @ApiDoc("Update a coupon", { errors: [400, 401, 403, 404] })
  update(@Param() { id }: IdParamDto, @Body() dto: UpdateCouponDto) {
    return this.coupons.update(id, dto);
  }

  @Roles(...ADMIN_WRITE) @Delete(":id")
  @ApiDoc("Soft-delete (deactivate) a coupon", { errors: [401, 403, 404] })
  remove(@Param() { id }: IdParamDto) {
    return this.coupons.remove(id);
  }

  @Get(":id/usage")
  @ApiDoc("Paginated usage history for a coupon", { errors: [401, 403, 404] })
  usage(@Param() { id }: IdParamDto, @Query() q: PaginationDto) {
    return this.coupons.usage(id, q);
  }
}
