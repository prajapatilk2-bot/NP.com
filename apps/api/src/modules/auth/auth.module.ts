import { AutomationModule } from "../automation/automation.module";
import { AnalyticsModule } from "../analytics/analytics.module";
import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { PassportModule } from "@nestjs/passport";
import { AdminAuthController } from "./admin-auth.controller";
import { AuthController } from "./auth.controller";
import { AuthService } from "./auth.service";
import { SettingsModule } from "../settings/settings.module";
import { SmsModule } from "../sms/sms.module";
import { VerificationService } from "./verification.service";
import { JwtStrategy } from "./jwt.strategy";

@Module({
  imports: [AutomationModule, AnalyticsModule, SettingsModule, SmsModule, PassportModule.register({ defaultStrategy: "jwt" }), JwtModule.register({})],
  controllers: [AuthController, AdminAuthController],
  providers: [AuthService, JwtStrategy, VerificationService],
  exports: [AuthService],
})
export class AuthModule {}
