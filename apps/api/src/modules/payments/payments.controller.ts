import { Body, Controller, Headers, HttpCode, Param, Post, RawBodyRequest, Req, UnauthorizedException } from "@nestjs/common";
import { SecurityAuditService } from "../../common/security/security-audit.service";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { ADMIN_ONLY } from "../../common/constants/roles";
import { ApiDoc } from "../../common/decorators/api-doc.decorator";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Public } from "../../common/decorators/public.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { RateLimit } from "../../common/guards/rate-limit.guard";
import type { AuthUser } from "../../common/types/auth-user";
import { CreatePaymentOrderDto, OrderIdParamDto, RefundDto, VerifyPaymentDto } from "./dto/payment.dto";
import { PaymentsService } from "./payments.service";

@ApiTags("Payments")
@Controller("payments")
export class PaymentsController {
  constructor(private readonly payments: PaymentsService, private readonly audit: SecurityAuditService) {}

  @Public() @ApiBearerAuth() @RateLimit({ bucket: "payments-create", limit: 20, windowMs: 15 * 60 * 1000 })
  @Post("create-order") @HttpCode(200)
  @ApiDoc("Create a Razorpay order for one of our orders", { description: "{ razorpayOrderId, amount (paise), currency, keyId }", errors: [400, 404, 409, 502, 503] })
  create(@Body() dto: CreatePaymentOrderDto, @CurrentUser() user?: AuthUser) {
    return this.payments.createOrder(dto, user);
  }

  @Public() @RateLimit({ bucket: "payments-verify", limit: 30, windowMs: 15 * 60 * 1000 })
  @Post("verify") @HttpCode(200)
  @ApiDoc("Verify the Razorpay checkout signature and confirm the order", { errors: [400, 404, 503] })
  verify(@Body() dto: VerifyPaymentDto) {
    return this.payments.verify(dto);
  }

  /** Authenticated by Razorpay's HMAC signature over the raw body, not by JWT. */
  @Public()
  @Post("webhook") @HttpCode(200)
  @ApiDoc("Razorpay webhook (payment.captured, payment.failed, refund.processed)", { errors: [400, 503] })
  async webhook(@Req() req: RawBodyRequest<Request>, @Headers("x-razorpay-signature") signature?: string) {
    try {
      return await this.payments.handleWebhook(req.rawBody, signature);
    } catch (e) {
      if (e instanceof UnauthorizedException) this.audit.log("WEBHOOK_SIGNATURE_FAIL", { ip: req.ip, userAgent: req.get("user-agent"), metadata: { source: "razorpay" } });
      throw e;
    }
  }
}

@ApiTags("Admin / Payments")
@ApiBearerAuth()
@Roles(...ADMIN_ONLY)
@Controller("admin/payments")
export class AdminPaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Post(":orderId/refund")
  @ApiDoc("Initiate a (partial or full) refund via Razorpay", { status: 201, errors: [400, 401, 403, 404, 502, 503] })
  refund(@Param() { orderId }: OrderIdParamDto, @Body() dto: RefundDto, @CurrentUser() admin: AuthUser) {
    return this.payments.refund(orderId, dto, admin);
  }
}
