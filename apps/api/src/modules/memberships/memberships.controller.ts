import { Body, Controller, Delete, Get, NotFoundException, Param, Patch, Post, Query, Req } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { ADMIN_ONLY, ADMIN_READ, ADMIN_WRITE } from "../../common/constants/roles";
import { ApiDoc } from "../../common/decorators/api-doc.decorator";
import { CurrentCustomer, CurrentUser, OptionalCustomer } from "../../common/decorators/current-user.decorator";
import { Public } from "../../common/decorators/public.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { IdParamDto } from "../../common/dto/id-param.dto";
import { RateLimit } from "../../common/guards/rate-limit.guard";
import type { AuthUser } from "../../common/types/auth-user";
import {
  CancelSubscriptionDto,
  CreateMembershipPlanDto,
  CreateSubscriptionDto,
  MembershipPlanDto,
  MembershipStatsDto,
  MemberProductPriceDto,
  MemberProductPriceQueryDto,
  MemberProductPriceResponseDto,
  MembershipSubscriptionDto,
  PlanQueryDto,
  SubscriptionQueryDto,
  UpdateMembershipPlanDto,
} from "./dto/membership.dto";
import { MembershipsService } from "./memberships.service";

/** Public membership plans (no auth required). */
@ApiTags("Memberships")
@Public()
@Controller("memberships")
export class MembershipsPublicController {
  constructor(private readonly memberships: MembershipsService) {}

  @Get("plans")
  @ApiDoc("List active membership plans", { errors: [400] })
  listPlans(@Query() q: PlanQueryDto) {
    return this.memberships.listPlans({ ...q, isActive: true });
  }

  @Get("plans/:slug")
  @ApiDoc("Get a public membership plan by slug", { errors: [404] })
  getPlanBySlug(@Param("slug") slug: string) {
    return this.memberships.getPlanBySlug(slug);
  }

  /** Customer's own subscription (guest → undefined). */
  @Get("me/subscription")
  @ApiDoc("The signed-in customer's active membership subscription (guest → 401)", { errors: [401, 404] })
  mySubscription(@CurrentCustomer() customer: AuthUser) {
    return this.memberships.listSubscriptions({ customerId: customer.id, isActive: true, page: 1, limit: 1 }).then((r) => r.data[0] ?? null);
  }

  /** Subscribe to a plan (customer). */
  @Post("me/subscription")
  @RateLimit({ bucket: "membership-subscribe", limit: 5, windowMs: 60 * 60 * 1000 })
  @ApiDoc("Subscribe to a membership plan (one active subscription per customer)", { status: 201, errors: [400, 401, 403, 409] })
  subscribe(@CurrentCustomer() customer: AuthUser, @Body() dto: CreateSubscriptionDto) {
    return this.memberships.createSubscription(customer.id, dto);
  }

  @Post("me/subscription/cancel")
  @ApiDoc("Cancel the customer's active subscription", { errors: [400, 401, 403, 404] })
  cancelSubscription(@CurrentCustomer() customer: AuthUser, @Body() dto: CancelSubscriptionDto) {
    return this.memberships.listSubscriptions({ customerId: customer.id, isActive: true, page: 1, limit: 1 }).then((r) => {
      const sub = r.data[0];
      if (!sub) throw new NotFoundException("No active subscription");
      return this.memberships.cancelSubscription(sub.id, dto);
    });
  }

  @Post("me/subscription/renew")
  @ApiDoc("Renew the customer's active subscription", { errors: [400, 401, 403, 404] })
  renewSubscription(@CurrentCustomer() customer: AuthUser) {
    return this.memberships.listSubscriptions({ customerId: customer.id, isActive: true, page: 1, limit: 1 }).then((r) => {
      const sub = r.data[0];
      if (!sub) throw new NotFoundException("No active subscription");
      return this.memberships.renewSubscription(sub.id);
    });
  }
}

/** Admin membership management. */
@ApiTags("Admin / Memberships")
@ApiBearerAuth()
@Roles(...ADMIN_READ)
@Controller("admin/memberships")
export class MembershipsAdminController {
  constructor(private readonly memberships: MembershipsService) {}

  @Get("plans")
  @ApiDoc("List all membership plans (admin)", { errors: [401, 403] })
  listPlans(@Query() q: PlanQueryDto) {
    return this.memberships.listPlans(q);
  }

  @Roles(...ADMIN_WRITE) @Post("plans")
  @ApiDoc("Create a membership plan", { status: 201, errors: [400, 401, 403, 409] })
  createPlan(@Body() dto: CreateMembershipPlanDto, @CurrentUser() admin: AuthUser) {
    return this.memberships.createPlan(dto, admin.id);
  }

  @Roles(...ADMIN_WRITE) @Patch("plans/:id")
  @ApiDoc("Update a membership plan", { errors: [400, 401, 403, 404, 409] })
  updatePlan(@Param() { id }: IdParamDto, @Body() dto: UpdateMembershipPlanDto, @CurrentUser() admin: AuthUser) {
    return this.memberships.updatePlan(id, dto, admin.id);
  }

  @Roles(...ADMIN_WRITE) @Delete("plans/:id")
  @ApiDoc("Delete a membership plan (blocked if active subscribers)", { errors: [400, 401, 403, 404, 409] })
  deletePlan(@Param() { id }: IdParamDto) {
    return this.memberships.deletePlan(id);
  }

  @Get("subscribers")
  @ApiDoc("List all membership subscriptions (admin)", { errors: [401, 403] })
  listSubscriptions(@Query() q: SubscriptionQueryDto) {
    return this.memberships.listSubscriptions(q);
  }

  @Roles(...ADMIN_WRITE) @Post("subscribers/:id/cancel")
  @ApiDoc("Cancel a subscription (admin)", { errors: [400, 401, 403, 404] })
  cancelSubscription(@Param() { id }: IdParamDto, @Body() dto: CancelSubscriptionDto) {
    return this.memberships.cancelSubscription(id, dto);
  }

  @Roles(...ADMIN_WRITE) @Post("subscribers/:id/renew")
  @ApiDoc("Renew a subscription (admin)", { errors: [400, 401, 403, 404] })
  renewSubscription(@Param() { id }: IdParamDto) {
    return this.memberships.renewSubscription(id);
  }

  @Get("product-pricing")
  @ApiDoc("List member product prices (admin)", { errors: [401, 403] })
  listMemberProductPrices(@Query() q: MemberProductPriceQueryDto) {
    return this.memberships.listMemberProductPrices(q);
  }

  @Roles(...ADMIN_WRITE) @Post("product-pricing")
  @ApiDoc("Set member price / free-for-members for a product", { status: 201, errors: [400, 401, 403, 404, 409] })
  setMemberProductPrice(@Body() dto: MemberProductPriceDto) {
    return this.memberships.setMemberProductPrice(dto);
  }

  @Roles(...ADMIN_WRITE) @Delete("product-pricing/:productId")
  @ApiDoc("Remove member pricing for a product", { errors: [400, 401, 403, 404] })
  removeMemberProductPrice(@Param("productId") productId: string) {
    return this.memberships.removeMemberProductPrice(productId);
  }

  @Get("stats")
  @ApiDoc("Membership dashboard stats", { errors: [401, 403] })
  stats() {
    return this.memberships.stats();
  }
}
