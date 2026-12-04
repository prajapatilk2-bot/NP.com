import type { Prisma } from "@nutropact/database";

export const toJson = (v: unknown): Prisma.InputJsonValue => v as Prisma.InputJsonValue;
