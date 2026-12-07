import { Controller, Get } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { PrismaClient } from "@nutropact/database";
import { Public } from "../common/decorators/public.decorator";

const DB_TIMEOUT_MS = 3_000;

/**
 * Liveness + DB check for Render's health check and UptimeRobot (GET /health, outside the /api/v1 prefix, no auth).
 * Always answers 200 so a brief database hiccup (e.g. Neon waking up) never gets the instance restarted; the body says "degraded".
 * Exposes nothing but status words and a timestamp.
 */
@ApiTags("Health")
@Controller("health")
export class HealthController {
  constructor(private readonly prisma: PrismaClient) {}

  @Public() @Get()
  async check() {
    const timestamp = new Date().toISOString();
    try {
      await Promise.race([
        this.prisma.$queryRaw`SELECT 1`,
        new Promise((_, reject) => setTimeout(() => reject(new Error("db timeout")), DB_TIMEOUT_MS).unref()),
      ]);
      return { status: "ok", db: "ok", timestamp };
    } catch {
      return { status: "degraded", db: "error", timestamp };
    }
  }
}
