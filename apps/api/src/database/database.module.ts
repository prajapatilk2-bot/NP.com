import { Global, Logger, Module, OnApplicationShutdown, OnModuleInit } from "@nestjs/common";
import { prisma, PrismaClient } from "@nutropact/database";
import { encryptValue, isEncrypted } from "../common/crypto/encryption";
import { settingsCryptoExtension } from "../common/security/settings-crypto.extension";
import { isSensitiveKey } from "../common/security/sensitive-keys";

/** Everything injects this extended client: sensitive Settings rows are AES-256-GCM encrypted at rest transparently. */
const securePrisma = prisma.$extends(settingsCryptoExtension) as unknown as PrismaClient;

@Global()
@Module({
  providers: [{ provide: PrismaClient, useValue: securePrisma }],
  exports: [PrismaClient],
})
export class DatabaseModule implements OnApplicationShutdown, OnModuleInit {
  /** One-off migration: encrypt sensitive Settings rows that were stored as plaintext before encryption existed. */
  async onModuleInit() {
    try {
      const rows = await prisma.settings.findMany({ where: { value: { not: "" } } });
      let n = 0;
      for (const r of rows) {
        if (isSensitiveKey(r.key) && !isEncrypted(r.value)) {
          await prisma.settings.update({ where: { key: r.key }, data: { value: encryptValue(r.value) } });
          n++;
        }
      }
      if (n) new Logger("Database").log(`Encrypted ${n} legacy plaintext setting(s) at rest`);
    } catch (e) {
      new Logger("Database").error(`Settings encryption migration failed: ${(e as Error).message}`);
    }
  }

  async onApplicationShutdown() {
    try {
      await prisma.$disconnect();
    } catch (e) {
      new Logger("Database").error(`Failed to disconnect cleanly: ${(e as Error).message}`);
    }
  }
}
