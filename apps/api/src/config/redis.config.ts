import { registerAs } from "@nestjs/config";

export interface RedisConnection {
  host: string;
  port: number;
  password?: string;
  db?: number;
  tls?: Record<string, never>;
}

export function parseRedisUrl(raw: string): RedisConnection {
  const u = new URL(raw);
  return {
    host: u.hostname,
    port: Number(u.port || 6379),
    password: u.password ? decodeURIComponent(u.password) : undefined,
    db: u.pathname && u.pathname.length > 1 ? Number(u.pathname.slice(1)) : undefined,
    tls: u.protocol === "rediss:" ? {} : undefined,
  };
}

export default registerAs("redis", () => ({
  url: process.env.REDIS_URL ?? "redis://localhost:6379",
}));
