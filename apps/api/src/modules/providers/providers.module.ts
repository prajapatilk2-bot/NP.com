import { Module } from "@nestjs/common";
import { PaymentsModule } from "../payments/payments.module";
import { SmsModule } from "../sms/sms.module";
import { WhatsAppModule } from "../whatsapp/whatsapp.module";
import { ProvidersAdminController } from "./providers-admin.controller";

@Module({ imports: [PaymentsModule, SmsModule, WhatsAppModule], controllers: [ProvidersAdminController] })
export class ProvidersModule {}
