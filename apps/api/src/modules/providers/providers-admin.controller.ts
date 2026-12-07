import { Controller, Get } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { ADMIN_ONLY } from "../../common/constants/roles";
import { ApiDoc } from "../../common/decorators/api-doc.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { PaymentGatewayRegistry } from "../payments/gateways/gateway.registry";
import { SmsService } from "../sms/sms.service";
import { WhatsAppProviderRegistry } from "../whatsapp/providers/whatsapp-provider.registry";

@ApiTags("Admin / Providers")
@ApiBearerAuth()
@Roles(...ADMIN_ONLY)
@Controller("admin/providers")
export class ProvidersAdminController {
  constructor(private readonly pay: PaymentGatewayRegistry, private readonly sms: SmsService, private readonly wa: WhatsAppProviderRegistry) {}

  @Get("status")
  @ApiDoc("Active provider and per-provider 'credentials saved' flag for payments, SMS and WhatsApp (never any secret)", { errors: [401, 403] })
  async status() {
    return {
      payment: { active: await this.pay.activeId(), providers: await Promise.all(this.pay.list().map(async (g) => ({ id: g.id, label: g.label, mode: g.getCheckoutMode(), configured: await g.isConfigured() }))) },
      sms: { active: await this.sms.activeId(), providers: await Promise.all(this.sms.list().map(async (p) => ({ id: p.id, configured: await p.isConfigured() }))) },
      whatsapp: { active: await this.wa.activeId(), providers: await Promise.all(this.wa.list().map(async (p) => ({ id: p.id, configured: await p.isConfigured() }))) },
    };
  }
}
