import "./load-env"; // keep first
import "reflect-metadata";
import { Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { NestFactory } from "@nestjs/core";
import { NestExpressApplication } from "@nestjs/platform-express";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import compression from "compression";
import helmet from "helmet";
import { AppModule } from "./app.module";
import { AllExceptionsFilter } from "./common/filters/all-exceptions.filter";
import { PrismaExceptionFilter } from "./common/filters/prisma-exception.filter";
import { createValidationPipe } from "./common/pipes/validation.pipe";

async function bootstrap() {
  // rawBody is needed to verify Razorpay webhook signatures.
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { rawBody: true });
  const config = app.get(ConfigService);
  const logger = new Logger("Bootstrap");

  const isProd = config.get<boolean>("app.isProduction") === true;
  const origins = config.get<string[]>("app.frontendUrls") ?? [];

  app.set("trust proxy", 1);
  app.use(helmet());
  app.use(compression());
  app.enableCors({
    origin: origins,
    credentials: true,
    exposedHeaders: ["X-Guest-Token"],
    allowedHeaders: ["Content-Type", "Authorization", "X-Guest-Token", "X-Anonymous-ID", "X-Ad-Cookies"],
  });
  app.setGlobalPrefix("api/v1");
  app.useGlobalPipes(createValidationPipe());
  // Later filters take precedence in Nest; AllExceptionsFilter also maps Prisma errors itself.
  app.useGlobalFilters(new AllExceptionsFilter(), new PrismaExceptionFilter());
  app.enableShutdownHooks();

  if (!isProd) {
    const doc = new DocumentBuilder()
      .setTitle("NutroPact API")
      .setDescription("NutroPact storefront + admin REST API")
      .setVersion("1.0")
      .addBearerAuth()
      .addApiKey({ type: "apiKey", name: "X-Guest-Token", in: "header" }, "guest-token")
      .build();
    SwaggerModule.setup("api/docs", app, SwaggerModule.createDocument(app, doc));
  }

  const port = config.get<number>("app.port") ?? 3001;
  await app.listen(port);
  logger.log(`API listening on :${port} (prefix /api/v1)${isProd ? "" : ` — docs at /api/docs`}`);
}

bootstrap().catch((err) => {
  // eslint-disable-next-line no-console
  console.error("Fatal bootstrap error:", err);
  process.exit(1);
});
