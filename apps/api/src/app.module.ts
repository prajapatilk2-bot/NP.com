import { BullModule } from "@nestjs/bull";
import { Module } from "@nestjs/common";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { APP_GUARD, APP_INTERCEPTOR } from "@nestjs/core";
import { CryptoModule } from "./common/crypto/crypto.module";
import { IpSecurityGuard } from "./common/security/ip-security.guard";
import { UserRateLimitGuard } from "./common/security/user-rate-limit.guard";
import { AdminAuditInterceptor } from "./common/interceptors/admin-audit.interceptor";
import { SecurityModule } from "./modules/security/security.module";
import { JwtAuthGuard } from "./common/guards/jwt-auth.guard";
import { RateLimitGuard } from "./common/guards/rate-limit.guard";
import { RolesGuard } from "./common/guards/roles.guard";
import { LoggingInterceptor } from "./common/interceptors/logging.interceptor";
import { TransformInterceptor } from "./common/interceptors/transform.interceptor";
import appConfig from "./config/app.config";
import databaseConfig from "./config/database.config";
import { envValidationSchema } from "./config/env.validation";
import jwtConfig from "./config/jwt.config";
import razorpayConfig from "./config/razorpay.config";
import redisConfig, { parseRedisUrl } from "./config/redis.config";
import { CacheModule } from "./common/cache/cache.module";
import { DatabaseModule } from "./database/database.module";
import { AdvertisingModule } from "./modules/advertising/advertising.module";
import { IntegrationsModule } from "./modules/integrations/integrations.module";
import { AnalyticsModule } from "./modules/analytics/analytics.module";
import { AuthModule } from "./modules/auth/auth.module";
import { CartModule } from "./modules/cart/cart.module";
import { CategoriesModule } from "./modules/categories/categories.module";
import { AutomationModule } from "./modules/automation/automation.module";
import { ConsentModule } from "./modules/consent/consent.module";
import { WhatsAppModule } from "./modules/whatsapp/whatsapp.module";
import { CmsModule } from "./modules/cms/cms.module";
import { CouponsModule } from "./modules/coupons/coupons.module";
import { PromotionsModule } from "./modules/promotions/promotions.module";
import { CustomersModule } from "./modules/customers/customers.module";
import { InventoryModule } from "./modules/inventory/inventory.module";
import { CheckoutModule } from "./modules/checkout/checkout.module";
import { OrdersModule } from "./modules/orders/orders.module";
import { PaymentsModule } from "./modules/payments/payments.module";
import { ProductsModule } from "./modules/products/products.module";
import { ProductSectionsModule } from "./modules/product-sections/product-sections.module";
import { ShippingModule } from "./modules/shipping/shipping.module";
import { PredictiveModule } from "./modules/predictive/predictive.module";
import { MobileModule } from "./modules/mobile/mobile.module";
import { SeoModule } from "./modules/seo/seo.module";
import { RecommendationsModule } from "./modules/recommendations/recommendations.module";
import { SegmentsModule } from "./modules/segments/segments.module";
import { SettingsModule } from "./modules/settings/settings.module";
import { HealthController } from "./health/health.controller";
import { MarketingModule } from "./modules/marketing/marketing.module";
import { ProvidersCoreModule } from "./common/providers/provider-settings.service";
import { MailModule } from "./common/mail/mail.service";
import { ProvidersModule } from "./modules/providers/providers.module";
import { AdminUsersModule } from "./modules/admin-users/admin-users.module";
import { SmsModule } from "./modules/sms/sms.module";
import { UploadsModule } from "./modules/uploads/uploads.module";
import { MediaModule } from "./modules/media/media.module";
import { ProductAuthModule } from "./modules/product-auth/product-auth.module";
import { BirthdayAutomationModule } from "./modules/birthday-automation/birthday-automation.module";
import { WalletModule } from "./modules/wallet/wallet.module";
import { MembershipsModule } from "./modules/memberships/memberships.module";

@Module({
  controllers: [HealthController],
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      load: [appConfig, databaseConfig, jwtConfig, redisConfig, razorpayConfig],
      validationSchema: envValidationSchema,
      validationOptions: { abortEarly: false },
      envFilePath: [".env", "../../.env"],
    }),
    DatabaseModule,
    CryptoModule,
    SecurityModule,
    CacheModule,
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        redis: { ...parseRedisUrl(config.getOrThrow<string>("redis.url")), maxRetriesPerRequest: null, enableReadyCheck: false },
      }),
    }),
    AuthModule,
    ProductsModule,
    ProductSectionsModule,
    CategoriesModule,
    InventoryModule,
    CartModule,
    CheckoutModule,
    OrdersModule,
    PaymentsModule,
    CouponsModule,
    PromotionsModule,
    CustomersModule,
    CmsModule,
    AnalyticsModule,
    SettingsModule,
    ProvidersCoreModule,
    MailModule,
    UploadsModule,
    MediaModule,
    SmsModule,
    ProvidersModule,
    SegmentsModule,
    AdvertisingModule,
    IntegrationsModule,
    ConsentModule,
    WhatsAppModule,
    AutomationModule,
    RecommendationsModule,
    SeoModule,
    MarketingModule,
    PredictiveModule,
    ShippingModule,
    MobileModule,
    AdminUsersModule,
    ProductAuthModule,
    BirthdayAutomationModule,
    WalletModule,
    MembershipsModule,
  ],
  providers: [
    // Order matters: rate limit → authenticate → authorise.
    { provide: APP_GUARD, useClass: IpSecurityGuard }, // blocked IPs, GLOBAL + per-route Redis tiers
    { provide: APP_GUARD, useClass: RateLimitGuard }, // legacy per-route in-memory buckets (@RateLimit)
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: UserRateLimitGuard }, // per-admin / per-customer tiers (needs req.user)
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_INTERCEPTOR, useClass: LoggingInterceptor },
    { provide: APP_INTERCEPTOR, useClass: AdminAuditInterceptor },
    { provide: APP_INTERCEPTOR, useClass: TransformInterceptor },
  ],
})
export class AppModule {}
