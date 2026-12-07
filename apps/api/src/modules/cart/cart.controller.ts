import { Body, Controller, Delete, Get, Headers, Param, Patch, Post, Res } from "@nestjs/common";
import { ApiBearerAuth, ApiHeader, ApiTags } from "@nestjs/swagger";
import type { Response } from "express";
import { ApiDoc } from "../../common/decorators/api-doc.decorator";
import { CurrentCustomer, CurrentUser } from "../../common/decorators/current-user.decorator";
import { Public } from "../../common/decorators/public.decorator";
import type { AuthUser } from "../../common/types/auth-user";
import { CartService } from "./cart.service";
import { AddCartBundleDto, AddCartItemDto, ApplyCouponDto, CartItemParamDto, MergeCartDto, UpdateCartItemDto } from "./dto/cart.dto";

type Summary = { guestToken: string | null };

@ApiTags("Cart")
@ApiBearerAuth()
@ApiHeader({ name: "X-Guest-Token", required: false, description: "UUID identifying a guest cart (returned by the first add-to-cart)" })
@Public() // guests allowed; a valid customer token is still honoured
@Controller("cart")
export class CartController {
  constructor(private readonly cart: CartService) {}

  /** Echo the guest token as a header so clients can persist it on first add. */
  private out<T extends Summary>(res: Response, summary: T): T {
    if (summary.guestToken) res.setHeader("X-Guest-Token", summary.guestToken);
    return summary;
  }

  @Get()
  @ApiDoc("Current cart with items, prices and totals")
  async get(@CurrentUser() user: AuthUser | undefined, @Headers("x-guest-token") gt: string | undefined, @Res({ passthrough: true }) res: Response) {
    return this.out(res, await this.cart.get(CartService.refFrom(user, gt)));
  }

  @Post("items")
  @ApiDoc("Add an item (creates a guest cart if needed)", { status: 201, errors: [400, 404, 409] })
  async add(@Body() dto: AddCartItemDto, @CurrentUser() user: AuthUser | undefined, @Headers("x-guest-token") gt: string | undefined, @Res({ passthrough: true }) res: Response) {
    return this.out(res, await this.cart.addItem(CartService.refFrom(user, gt), dto));
  }

  @Patch("items/:itemId")
  @ApiDoc("Change an item's quantity", { errors: [400, 404, 409] })
  async update(@Param() { itemId }: CartItemParamDto, @Body() dto: UpdateCartItemDto, @CurrentUser() user: AuthUser | undefined, @Headers("x-guest-token") gt: string | undefined, @Res({ passthrough: true }) res: Response) {
    return this.out(res, await this.cart.updateItem(CartService.refFrom(user, gt), itemId, dto.quantity));
  }

  @Delete("items/:itemId")
  @ApiDoc("Remove an item", { errors: [404] })
  async remove(@Param() { itemId }: CartItemParamDto, @CurrentUser() user: AuthUser | undefined, @Headers("x-guest-token") gt: string | undefined, @Res({ passthrough: true }) res: Response) {
    return this.out(res, await this.cart.removeItem(CartService.refFrom(user, gt), itemId));
  }

  @Post("bundles")
  @ApiDoc("Add a bundle (all its items, at the bundle price)", { status: 201, errors: [400, 404, 409] })
  async addBundle(@Body() dto: AddCartBundleDto, @CurrentUser() user: AuthUser | undefined, @Headers("x-guest-token") gt: string | undefined, @Res({ passthrough: true }) res: Response) {
    return this.out(res, await this.cart.addBundle(CartService.refFrom(user, gt), dto.bundleId, dto.quantity));
  }

  @Patch("bundles/:itemId")
  @ApiDoc("Change a bundle line's quantity", { errors: [400, 404, 409] })
  async updateBundle(@Param() { itemId }: CartItemParamDto, @Body() dto: UpdateCartItemDto, @CurrentUser() user: AuthUser | undefined, @Headers("x-guest-token") gt: string | undefined, @Res({ passthrough: true }) res: Response) {
    return this.out(res, await this.cart.updateBundle(CartService.refFrom(user, gt), itemId, dto.quantity));
  }

  @Delete("bundles/:itemId")
  @ApiDoc("Remove a bundle line", { errors: [404] })
  async removeBundle(@Param() { itemId }: CartItemParamDto, @CurrentUser() user: AuthUser | undefined, @Headers("x-guest-token") gt: string | undefined, @Res({ passthrough: true }) res: Response) {
    return this.out(res, await this.cart.removeBundle(CartService.refFrom(user, gt), itemId));
  }

  @Delete()
  @ApiDoc("Clear the cart")
  async clear(@CurrentUser() user: AuthUser | undefined, @Headers("x-guest-token") gt: string | undefined, @Res({ passthrough: true }) res: Response) {
    return this.out(res, await this.cart.clear(CartService.refFrom(user, gt)));
  }

  @Post("apply-coupon")
  @ApiDoc("Apply a coupon code to the cart", { errors: [400] })
  async apply(@Body() dto: ApplyCouponDto, @CurrentUser() user: AuthUser | undefined, @Headers("x-guest-token") gt: string | undefined, @Res({ passthrough: true }) res: Response) {
    return this.out(res, await this.cart.applyCoupon(CartService.refFrom(user, gt), user?.type === "customer" ? user.id : undefined, dto.code));
  }

  @Delete("coupon")
  @ApiDoc("Remove the applied coupon")
  async removeCoupon(@CurrentUser() user: AuthUser | undefined, @Headers("x-guest-token") gt: string | undefined, @Res({ passthrough: true }) res: Response) {
    return this.out(res, await this.cart.removeCoupon(CartService.refFrom(user, gt)));
  }

  // Not public-optional: requires a customer token.
  @Post("merge")
  @ApiDoc("Merge a guest cart into the logged-in customer's cart (call after login)", { errors: [400, 401, 403] })
  async merge(@Body() dto: MergeCartDto, @CurrentCustomer() user: AuthUser) {
    return this.cart.merge(user, dto.guestToken);
  }
}
