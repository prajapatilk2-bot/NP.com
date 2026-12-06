/** Fail fast on a mis-configured environment. Runs in bootstrap before NestFactory.create. */
export function validateStartupEnv(env: NodeJS.ProcessEnv = process.env): void {
  const required = ["DATABASE_URL", "REDIS_URL", "JWT_SECRET", "JWT_REFRESH_SECRET", "APP_ENCRYPTION_KEY", "STOREFRONT_URL", "ADMIN_URL"];
  for (const name of required) {
    if (!env[name]) fatal(`Missing env var: ${name}`);
  }
  if ((env.JWT_SECRET as string).length < 32) fatal("JWT_SECRET must be at least 32 characters");
  if (!/^[0-9a-f]{64}$/i.test(env.APP_ENCRYPTION_KEY as string)) fatal("APP_ENCRYPTION_KEY must be exactly 64 hex characters");
  if (!/^postgres(ql)?:\/\//.test(env.DATABASE_URL as string)) fatal("DATABASE_URL must start with postgresql:// or postgres://");
  // eslint-disable-next-line no-console
  console.log("✅ Environment validation passed");
}

function fatal(msg: string): never {
  // eslint-disable-next-line no-console
  console.error(`FATAL: ${msg}`);
  process.exit(1);
}
