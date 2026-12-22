import { Body, Controller, Get, Headers, HttpCode, Param, Patch, Post, Query, Req, UseGuards } from "@nestjs/common";
import { OwnershipGuard, Owns } from "../../common/security/ownership.guard";
import type { Request } from "express";
import { parseAdCookies } from "../integrations/integrations.util";
import { ApiBearerAuth, ApiHeader, ApiTags } from "@nestjs/swagger";
import { ADMIN_READ, ADMIN_WRITE } from "../../common/constants/roles";
import { ApiDoc } from "../../common/decorators/api-doc.decorator";
import { CurrentCustomer, CurrentUser } from "../../common/decorators/current-user.decorator";
import { Public } from "../../common/decorators/public.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { IdParamDto } from "../../common/dto/id-param.dto";
import { PaginationDto } from "../../common/dto/pagination.dto";
import { RateLimit } from "../../common/guards/rate-limit.guard";
import type { AuthUser } from "../../common/types/auth-user";
import { CartService } from "../cart/cart.service";
import { AddOrderNoteDto, AdminOrderQueryDto, CheckoutQuoteDto, CreateOrderDto, CreateTokenOrderDto, OrderNumberParamDto, TrackOrderQueryDto, UpdateFulfillmentDto, UpdateOrderStatusDto } from "./dto/order.dto";
import { OrdersService } from "./orders.service";

@ApiTags("Orders")
@Controller("orders")
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Public() @ApiBearerAuth() @ApiHeader({ name: "X-Guest-Token", required: false }) @RateLimit({ bucket: "checkout-quote", limit: 120, windowMs: 15 * 60 * 1000 })
  @Post("quote") @HttpCode(200)
  @ApiDoc("Checkout quote: delivery, COD fee, prepaid saving, tax, total, pay-now and due-on-delivery for every payment method", { errors: [400, 404] })
  quote(@Body() dto: CheckoutQuoteDto, @CurrentUser() user: AuthUser | undefined, @Headers("x-guest-token") gt?: string) {
    return this.orders.quote(user, CartService.refFrom(user, gt), dto);
  }

  @Public() @ApiBearerAuth()
  @ApiHeader({ name: "X-Guest-Token", required: false })
  @Post()
  @ApiDoc("Create an order from a cart (guest or customer). Reserves stock immediately.", { status: 201, description: "{ orderId, orderNumber, paymentDetails }", errors: [400, 403, 404, 409] })
  create(@Body() dto: CreateOrderDto, @CurrentUser() user: AuthUser | undefined, @Headers("x-guest-token") gt?: string, @Headers("x-anonymous-id") anonymousId?: string, @Headers("x-ad-cookies") adCookies?: string, @Req() req?: Request) {
    const cookies = parseAdCookies(adCookies); // null = no ad consent: nothing about this visitor is remembered for ad platforms
    const ad = cookies ? { ...cookies, ip: req?.ip, userAgent: req?.get("user-agent")?.slice(0, 500) } : undefined;
    return this.orders.create(user, CartService.refFrom(user, gt), dto, anonymousId?.slice(0, 64), ad);
  }

  @ApiBearerAuth() @Get()
  @ApiDoc("Customer order history", { errors: [401, 403] })
  list(@CurrentCustomer() user: AuthUser, @Query() q: PaginationDto) {
    return this.orders.listForCustomer(user.id, q);
  }

  // Declared before :orderNumber so "track" is not captured as an order number.
  @Public() @RateLimit({ bucket: "order-track", limit: 10, windowMs: 15 * 60 * 1000 })
  @Get("track")
  @ApiDoc("Guest order tracking by email + order number", { errors: [400, 404, 429] })
  track(@Query() q: TrackOrderQueryDto) {
    return this.orders.track(q);
  }

  @ApiBearerAuth() @UseGuards(OwnershipGuard) @Owns("order") @Get(":orderNumber")
  @ApiDoc("Order detail (own orders only)", { errors: [401, 403, 404] })
  detail(@CurrentCustomer() user: AuthUser, @Param() { orderNumber }: OrderNumberParamDto) {
    return this.orders.detailForCustomer(user.id, orderNumber);
  }

  @ApiBearerAuth() @UseGuards(OwnershipGuard) @Owns("order") @Post(":orderNumber/cancel") @HttpCode(200)
  @ApiDoc("Cancel an order (only PENDING or CONFIRMED)", { errors: [401, 403, 404, 409] })
  cancel(@CurrentCustomer() user: AuthUser, @Param() { orderNumber }: OrderNumberParamDto) {
    return this.orders.customerCancel(user.id, orderNumber);
  }
}

@ApiTags("Payments")
@Controller("payments")
export class TokenOrderController {
  constructor(private readonly orders: OrdersService) {}

  @Public() @ApiBearerAuth() @ApiHeader({ name: "X-Guest-Token", required: false }) @RateLimit({ bucket: "payments-token", limit: 20, windowMs: 15 * 60 * 1000 })
  @Post("create-token-order") @HttpCode(200)
  @ApiDoc("Create a payment on the ACTIVE gateway for the partial-COD token amount only", { description: "{ razorpayOrderId, amount (paise), tokenAmount, keyId, remainingAmount }. Then POST /orders with paymentMethod PARTIAL_COD.", errors: [400, 404, 409, 502, 503] })
  create(@Body() dto: CreateTokenOrderDto, @CurrentUser() user: AuthUser | undefined, @Headers("x-guest-token") gt?: string, @Req() req?: Request) {
    return this.orders.createTokenOrder(user, CartService.refFrom(user, gt), dto, req ? `${req.protocol}://${req.get("host") ?? ""}` : undefined);
  }
}

@ApiTags("Admin / Orders")
@ApiBearerAuth()
@Roles(...ADMIN_READ)
@Controller("admin/orders")
export class AdminOrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Get()
  @ApiDoc("List orders (filters: status, paymentStatus, dateFrom, dateTo, search)", { errors: [400, 401, 403] })
  list(@Query() q: AdminOrderQueryDto) {
    return this.orders.adminList(q);
  }

  @Get(":id")
  @ApiDoc("Full order detail", { errors: [401, 403, 404] })
  detail(@Param() { id }: IdParamDto) {
    return this.orders.adminDetail(id);
  }

  @Roles(...ADMIN_WRITE) @Patch(":id/status")
  @ApiDoc("Change order status (validated transitions)", { errors: [400, 401, 403, 404, 409] })
  status(@Param() { id }: IdParamDto, @Body() dto: UpdateOrderStatusDto, @CurrentUser() admin: AuthUser) {
    return this.orders.adminUpdateStatus(id, dto, admin.id);
  }

  @Roles(...ADMIN_WRITE) @Patch(":id/fulfillment")
  @ApiDoc("Update fulfillment status and tracking number", { errors: [400, 401, 403, 404] })
  fulfillment(@Param() { id }: IdParamDto, @Body() dto: UpdateFulfillmentDto, @CurrentUser() admin: AuthUser) {
    return this.orders.adminUpdateFulfillment(id, dto, admin.id);
  }

  @Roles(...ADMIN_WRITE) @Post(":id/notes")
  @ApiDoc("Add an internal note", { status: 201, errors: [400, 401, 403, 404] })
  note(@Param() { id }: IdParamDto, @Body() dto: AddOrderNoteDto, @CurrentUser() admin: AuthUser) {
    return this.orders.adminAddNote(id, dto.note, admin.id);
  }
}
