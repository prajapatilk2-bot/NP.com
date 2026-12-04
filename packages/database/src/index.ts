import { PrismaClient } from "@prisma/client";

/**
 * Global singleton so Next.js hot reload (and any watch-mode runner)
 * does not open a new connection pool on every module re-evaluation.
 */
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma: PrismaClient =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "production" ? ["error"] : ["warn", "error"],
  });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}

export { Prisma, PrismaClient } from "@prisma/client";
export * from "@prisma/client";
export default prisma;
