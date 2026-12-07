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
import { validateStartupEnv } from "./common/startup-validator";
import { bodyParsers, extraSecurityHeaders, requestId, sanitizeInput } from "./common/security/request-middleware";
import { AllExceptionsFilter } from "./common/filters/all-exceptions.filter";
import { PrismaExceptionFilter } from "./common/filters/prisma-exception.filter";
import { createValidationPipe } from "./common/pipes/validation.pipe";

async function bootstrap() {
  // Fail fast on a mis-configured environment BEFORE anything else starts.
  validateStartupEnv();
  // bodyParser:false → we install our own parsers (per-route size limits, raw body kept for webhook signatures, safe JSON reviver).
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: false });
  const config = app.get(ConfigService);
  const logger = new Logger("Bootstrap");

  const isProd = config.get<boolean>("app.isProduction") === true;
  // CORS: only the storefront + admin origins (no-Origin requests — curl, server-to-server, webhooks — are allowed).
  const allowedOrigins = [process.env.STOREFRONT_URL, process.env.ADMIN_URL].filter((o): o is string => !!o).map((o) => o.replace(/\/$/, ""));

  app.set("trust proxy", 1);
  app.disable("x-powered-by");
  app.use(requestId);
  app.use(
    helmet({
      contentSecurityPolicy: false, // the API serves JSON; the storefront sets its own CSP
      crossOriginEmbedderPolicy: false,
      crossOriginOpenerPolicy: { policy: "same-origin" },
      crossOriginResourcePolicy: { policy: "cross-origin" },
      dnsPrefetchControl: { allow: false },
      frameguard: { action: "deny" },
      hidePoweredBy: true,
      hsts: { maxAge: 31_536_000, includeSubDomains: true, preload: true },
      ieNoOpen: true,
      noSniff: true,
      originAgentCluster: true,
      referrerPolicy: { policy: "strict-origin-when-cross-origin" },
      xssFilter: true,
    }),
  );
  app.use(extraSecurityHeaders);
  app.use(compression());
  app.use(bodyParsers());
  app.use(sanitizeInput);
  app.enableCors({
    origin: (origin: string | undefined, cb: (err: Error | null, allow?: boolean) => void) => cb(null, !origin || allowedOrigins.includes(origin)),
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    credentials: true,
    maxAge: 86_400,
    exposedHeaders: ["X-Guest-Token", "X-Request-ID", "Retry-After"],
    allowedHeaders: ["Content-Type", "Authorization", "X-Anonymous-ID", "X-Request-ID", "X-CSRF-Token", "X-Guest-Token", "X-Ad-Cookies"],
  });
  app.setGlobalPrefix("api/v1", { exclude: ["health"] }); // /health stays at the root for Render / UptimeRobot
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
