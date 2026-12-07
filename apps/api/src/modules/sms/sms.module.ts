import { Module } from "@nestjs/common";
import { WhatsAppModule } from "../whatsapp/whatsapp.module";
import { OrderSmsService } from "./order-sms.service";
import { Fast2SmsProvider } from "./providers/fast2sms.provider";
import { Msg91Provider } from "./providers/msg91.provider";
import { TwilioProvider } from "./providers/twilio.provider";
import { AdminSmsController } from "./sms.controller";
import { SmsService } from "./sms.service";

@Module({
  imports: [WhatsAppModule],
  controllers: [AdminSmsController],
  providers: [SmsService, OrderSmsService, Msg91Provider, Fast2SmsProvider, TwilioProvider],
  exports: [SmsService, OrderSmsService],
})
export class SmsModule {}
