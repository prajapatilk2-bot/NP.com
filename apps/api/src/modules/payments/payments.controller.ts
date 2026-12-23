import { Body, Controller, Get, HttpCode, NotFoundException, Param, Post, Query, RawBodyRequest, Req, Res, UnauthorizedException } from "@nestjs/common";
import { SecurityAuditService } from "../../common/security/security-audit.service";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import type { Request, Response } from "express";
import { ADMIN_ONLY } from "../../common/constants/roles";
import { ApiDoc } from "../../common/decorators/api-doc.decorator";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Public } from "../../common/decorators/public.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { RateLimit } from "../../common/guards/rate-limit.guard";
import type { AuthUser } from "../../common/types/auth-user";
import { CreatePaymentOrderDto, OrderIdParamDto, RefundDto, WalletReturnDto, TestGatewayDto, VerifyGatewayPaymentDto, VerifyPaymentDto, VerifyTokenDto } from "./dto/payment.dto";
import { PaymentsService } from "./payments.service";
import { TokenPaymentService } from "./token-payment.service";

@ApiTags("Payments")
@Controller("payments")
export class PaymentsController {
  constructor(private readonly payments: PaymentsService, private readonly audit: SecurityAuditService, private readonly tokens: TokenPaymentService) {}

  @Public() @ApiBearerAuth() @RateLimit({ bucket: "payments-create", limit: 20, windowMs: 15 * 60 * 1000 })
  @Post("create-order") @HttpCode(200)
  @ApiDoc("Create a payment with the ACTIVE gateway for one of our orders", { description: "{ gateway, mode: sdk|redirect, gatewayOrderId, amount (paise), currency, publicKey?, checkoutData?, paymentUrl? } (Razorpay also: razorpayOrderId, keyId). 503 when the active gateway has no credentials.", errors: [400, 404, 409, 502, 503] })
  create(@Body() dto: CreatePaymentOrderDto, @Req() req: Request, @CurrentUser() user?: AuthUser) {
    return this.payments.createOrder(dto, user, `${req.protocol}://${req.get("host") ?? ""}`);
  }

  @Public() @Get("gateway-info")
  @ApiDoc("Active payment gateway for the checkout page: { gateway, mode: sdk|redirect, publicKey? } (never a secret)")
  gatewayInfo() { return this.payments.gatewayInfo(); }

  @Public() @RateLimit({ bucket: "payments-verify", limit: 30, windowMs: 15 * 60 * 1000 })
  @Post("verify-gateway") @HttpCode(200)
  @ApiDoc("Confirm a Cashfree (SDK) payment — the gateway is asked directly whether the order is PAID", { errors: [400, 404, 503] })
  verifyGateway(@Body() dto: VerifyGatewayPaymentDto) { return this.payments.verifyGateway(dto); }

  /** PayU / CCAvenue / Cashfree send the customer's browser back here (GET or POST). Authenticated by the gateway's hash / encryption. */
  @Public() @RateLimit({ bucket: "payments-token-verify", limit: 60, windowMs: 15 * 60 * 1000 })
  @Post("verify-token") @HttpCode(200)
  @ApiDoc("Is this partial-COD token paid? Verified server-side (gateway query / signed return / webhook). Then POST /orders with paymentMethod=PARTIAL_COD and tokenOrderId.", { description: "{ paid, tokenAmount, gateway }. The order is created afterwards; nothing is confirmed here.", errors: [400, 404, 409] })
  async verifyToken(@Body() dto: VerifyTokenDto) {
    const r = await this.tokens.status(dto.tokenOrderId, { paymentId: dto.tokenPaymentId, signature: dto.tokenSignature });
    if (!r) throw new NotFoundException("Unknown or expired token payment");
    return { tokenOrderId: dto.tokenOrderId, ...r };
  }

  @Public() @RateLimit({ bucket: "payments-return", limit: 60, windowMs: 15 * 60 * 1000 })
  @Get("return")
  @ApiDoc("Browser return from a redirect gateway (GET): verifies the payment, updates the order, then 303-redirects to the storefront", { status: 303 })
  returnGet(@Query("gateway") gateway: string, @Query() query: Record<string, string>, @Req() req: Request, @Res() res: Response) { return this.paymentReturn(gateway, query, req, res); }

  @Public() @RateLimit({ bucket: "payments-return", limit: 60, windowMs: 15 * 60 * 1000 })
  @Post("return")
  @ApiDoc("Browser return from a redirect gateway (form POST, e.g. PayU / CCAvenue): same as the GET form", { status: 303 })
  returnPost(@Query("gateway") gateway: string, @Query() query: Record<string, string>, @Req() req: Request, @Res() res: Response) { return this.paymentReturn(gateway, query, req, res); }

  private async paymentReturn(gateway: string, query: Record<string, string>, req: Request, res: Response) {
    const body = req.body && typeof req.body === "object" && !Buffer.isBuffer(req.body) ? (req.body as Record<string, unknown>) : {};
    const params: Record<string, string> = {};
    for (const [k, v] of Object.entries({ ...query, ...body })) if (typeof v === "string") params[k] = v;
    const url = await this.payments.handleReturn(gateway, params);
    res.redirect(303, url);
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
  @ApiDoc("Payment webhook for every gateway (routed by x-razorpay-signature / x-webhook-signature / body shape, or ?gateway=)", { description: "Razorpay: payment.captured, payment.failed, refund.processed. Cashfree: PAYMENT_SUCCESS/FAILED, REFUND_STATUS. PayU: signed form post. CCAvenue: encrypted encResp.", errors: [400, 401, 503] })
  async webhook(@Req() req: RawBodyRequest<Request>, @Query("gateway") hint?: string) {
    const headers: Record<string, string | undefined> = {};
    for (const [k, v] of Object.entries(req.headers)) headers[k.toLowerCase()] = Array.isArray(v) ? v[0] : v;
    try {
      return await this.payments.handleWebhook(req.rawBody, headers, hint);
    } catch (e) {
      if (e instanceof UnauthorizedException) this.audit.log("WEBHOOK_SIGNATURE_FAIL", { ip: req.ip, userAgent: req.get("user-agent"), metadata: { source: hint ?? (headers["x-razorpay-signature"] ? "razorpay" : headers["x-webhook-signature"] ? "cashfree" : "payment-gateway") } });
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

  @Post("test-gateway") @HttpCode(200)
  @RateLimit({ bucket: "payments-test", limit: 10, windowMs: 60_000 })
  @ApiDoc("Save & Test: create a ₹1 test order with the given (default: active) gateway; nothing is stored", { errors: [400, 401, 403] })
  testGateway(@Body() dto: TestGatewayDto) { return this.payments.testGateway(dto.gateway); }

  @Post(":orderId/refund")
  @ApiDoc("Initiate a (partial or full) refund via the gateway that took the payment (CCAvenue: logged for manual processing)", { status: 201, errors: [400, 401, 403, 404, 502, 503] })
  refund(@Param() { orderId }: OrderIdParamDto, @Body() dto: RefundDto, @CurrentUser() admin: AuthUser) {
    return this.payments.refund(orderId, dto, admin);
  }

  @Post(":orderId/wallet-return")
  @ApiDoc("Give back wallet-paid (NutroPact Cash) money on an order to the customer's wallet: part, or all that is left", { status: 201, errors: [400, 401, 403, 404] })
  walletReturn(@Param() { orderId }: OrderIdParamDto, @Body() dto: WalletReturnDto, @CurrentUser() admin: AuthUser) {
    return this.payments.returnWalletPaid(orderId, dto.amountPaise, dto.reason, admin);
  }
}
