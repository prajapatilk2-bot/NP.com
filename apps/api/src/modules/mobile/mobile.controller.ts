import { Body, Controller, Get, Param, Post } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { ApiDoc } from "../../common/decorators/api-doc.decorator";
import { CurrentCustomer, OptionalCustomer } from "../../common/decorators/current-user.decorator";
import { Public } from "../../common/decorators/public.decorator";
import { RateLimit } from "../../common/guards/rate-limit.guard";
import type { AuthUser } from "../../common/types/auth-user";
import { SlugParamDto } from "../products/dto/product.dto";
import { DeviceTokenDto } from "./dto/mobile.dto";
import { MobileService } from "./mobile.service";

@ApiTags("Mobile")
@Controller("mobile")
export class MobileController {
  constructor(private readonly mobile: MobileService) {}

  @Public() @Get("config")
  @ApiDoc("App configuration: versions, maintenance flag, feature flags, store info and the PUBLIC Razorpay key id (60s cache)")
  config() { return this.mobile.config(); }

  @Public() @Get("home")
  @ApiDoc("Everything the home screen needs in one request; personalised when a customer token is sent. Failing sections degrade to empty (60s cache)")
  home(@OptionalCustomer() user?: AuthUser) { return this.mobile.home(user?.id); }

  @Public() @Get("product/:slug")
  @ApiDoc("Product detail + bought-together + similar (max 4 each) + inWishlist", { errors: [404] })
  product(@Param() { slug }: SlugParamDto, @OptionalCustomer() user?: AuthUser) { return this.mobile.product(slug, user?.id); }

  @ApiBearerAuth() @Post("device-token")
  @RateLimit({ bucket: "mobile-device-token", limit: 30, windowMs: 60_000 })
  @ApiDoc("Register a push notification device token (stored only; sending is a future feature)", { status: 201, errors: [400, 401, 403] })
  deviceToken(@CurrentCustomer() user: AuthUser, @Body() dto: DeviceTokenDto) { return this.mobile.registerDeviceToken(user.id, dto); }
}
