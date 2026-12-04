import { Global, Logger, Module, OnApplicationShutdown } from "@nestjs/common";
import { prisma, PrismaClient } from "@nutropact/database";

@Global()
@Module({
  providers: [{ provide: PrismaClient, useValue: prisma }],
  exports: [PrismaClient],
})
export class DatabaseModule implements OnApplicationShutdown {
  async onApplicationShutdown() {
    try {
      await prisma.$disconnect();
    } catch (e) {
      new Logger("Database").error(`Failed to disconnect cleanly: ${(e as Error).message}`);
    }
  }
}
