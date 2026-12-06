import { InjectQueue } from "@nestjs/bull";
import { Body, Controller, Headers, HttpCode, Logger, Param, Post, Req, UnauthorizedException } from "@nestjs/common";
import { SecurityAuditService } from "../../../common/security/security-audit.service";
import { WebhookAuthError } from "../providers/shipping-provider.interface";
import { ApiTags } from "@nestjs/swagger";
import type { Queue } from "bull";
import type { Request } from "express";
import { ApiDoc } from "../../../common/decorators/api-doc.decorator";
import { Public } from "../../../common/decorators/public.decorator";
import { RateLimit } from "../../../common/guards/rate-limit.guard";
import { ProviderFactory } from "../providers/provider.factory";
import { ProviderIdParamDto } from "../dto/shipping.dto";
import { Q_TRACKING } from "../shipping.constants";

/** Courier push notifications. Authenticated by each provider's own secret/signature (not JWT). Always 200 and never blocks on processing. */
@ApiTags("Shipping")
@Controller("shipping/webhook")
export class ShippingWebhookController {
  private readonly log = new Logger("ShippingWebhook");
  constructor(private readonly factory: ProviderFactory, @InjectQueue(Q_TRACKING) private readonly queue: Queue, private readonly audit: SecurityAuditService) {}

  @Public() @Post(":providerId") @HttpCode(200)
  @RateLimit({ bucket: "shipping-webhook", limit: 600, windowMs: 60_000 })
  @ApiDoc("Courier tracking webhook (200 when authenticated, 401 + CRITICAL audit event on a missing/invalid secret or signature)", { errors: [401] })
  async receive(@Param() { providerId }: ProviderIdParamDto, @Body() body: unknown, @Headers() headers: Record<string, string>, @Req() req: Request & { rawBody?: Buffer }) {
    try {
      const provider = await this.factory.getAnyProvider(providerId);
      const update = await provider.parseWebhook(body, headers, req.rawBody);
      if (update) this.queue.add({ kind: "webhook", awb: update.awb, update }, { removeOnComplete: true, removeOnFail: 50 }).catch((e: Error) => this.log.error(`could not queue webhook: ${e.message}`)); // fire-and-forget
    } catch (e) {
      if (e instanceof WebhookAuthError) {
        this.audit.log("WEBHOOK_SIGNATURE_FAIL", { ip: req.ip, userAgent: req.get("user-agent"), metadata: { source: "shipping", provider: providerId.slice(0, 40) } });
        throw new UnauthorizedException("Invalid webhook signature");
      }
      this.log.warn(`webhook for provider ${providerId.slice(0, 20)} not processed: ${(e as Error).message}`);
    }
    return { received: true };
  }
}
