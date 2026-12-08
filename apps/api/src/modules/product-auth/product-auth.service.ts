import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "crypto";
import { PrismaClient } from "@nutropact/database";
import type { GenerateBatchDto, VerifyCodeDto } from "./product-auth.dto";
import { AuthBatchStatus, AuthCodeStatus, ScanResult } from "@nutropact/database";

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function generateCode(): string {
  // 12 uppercase alphanumeric characters (URL-safe, human-readable)
  return randomBytes(9).toString("base64url").toUpperCase().slice(0, 12);
}

function hmacCode(code: string): string {
  const secret = process.env.AUTH_CODE_SECRET;
  if (!secret) throw new Error("AUTH_CODE_SECRET is not set");
  return createHmac("sha256", secret).update(code).digest("hex");
}

@Injectable()
export class ProductAuthService {
  private readonly logger = new Logger(ProductAuthService.name);

  constructor(private readonly prisma: PrismaClient) {}

  async generateBatch(dto: GenerateBatchDto, adminId?: string) {
    const shelfLife = dto.shelfLifeDays ?? 730;
    const buffer = dto.bufferDays ?? 90;
    const production = new Date(dto.productionDate);
    const expiresAt = new Date(production);
    expiresAt.setDate(expiresAt.getDate() + shelfLife + buffer);

    // Generate plaintext codes — returned ONCE, never stored
    const plainCodes: string[] = [];
    const hashes: string[] = [];
    for (let i = 0; i < dto.codeCount; i++) {
      const code = generateCode();
      plainCodes.push(code);
      hashes.push(sha256(hmacCode(code)));
    }

    const batch = await this.prisma.productAuthBatch.create({
      data: {
        name: dto.name,
        skuId: dto.skuId,
        productionDate: production,
        shelfLifeDays: shelfLife,
        bufferDays: buffer,
        expiresAt,
        codeCount: dto.codeCount,
        createdBy: adminId,
        codes: {
          createMany: {
            data: hashes.map((h) => ({ codeHash: h })),
          },
        },
      },
      select: { id: true, name: true, expiresAt: true, codeCount: true },
    });

    return { batch, codes: plainCodes };
  }

  async verify(dto: VerifyCodeDto, ip?: string, userAgent?: string) {
    // Step 1: Hash the submitted code
    let codeHash: string;
    try {
      codeHash = sha256(hmacCode(dto.code));
    } catch {
      return { result: ScanResult.INVALID };
    }

    // Step 2: Look up by hash
    const record = await this.prisma.productAuthCode.findUnique({
      where: { codeHash },
      include: { batch: true },
    });

    if (!record) {
      return { result: ScanResult.INVALID };
    }

    // Step 3: Batch expiry check
    const now = new Date();
    if (record.batch.status !== AuthBatchStatus.ACTIVE || record.batch.expiresAt < now) {
      await this.logScan(record.id, ScanResult.EXPIRED, ip, userAgent);
      return { result: ScanResult.EXPIRED };
    }

    // Step 4: Code-level status checks
    if (record.status === AuthCodeStatus.EXPIRED) {
      await this.logScan(record.id, ScanResult.EXPIRED, ip, userAgent);
      return { result: ScanResult.EXPIRED };
    }

    if (record.status === AuthCodeStatus.FLAGGED) {
      await this.logScan(record.id, ScanResult.SUSPICIOUS, ip, userAgent);
      return { result: ScanResult.SUSPICIOUS };
    }

    if (record.status === AuthCodeStatus.VERIFIED) {
      // Geo-velocity detection: same code, different country within 24h
      let result: ScanResult = ScanResult.ALREADY_VERIFIED;
      const country = await this.resolveCountry(ip);
      if (
        country &&
        record.firstVerifiedCountry &&
        country !== record.firstVerifiedCountry &&
        record.firstVerifiedAt &&
        now.getTime() - record.firstVerifiedAt.getTime() < 24 * 60 * 60 * 1000
      ) {
        result = ScanResult.SUSPICIOUS;
        await this.prisma.productAuthCode.update({
          where: { id: record.id },
          data: { status: AuthCodeStatus.FLAGGED },
        });
        await this.prisma.productAuthBatch.update({
          where: { id: record.batch.id },
          data: { flaggedCount: { increment: 1 } },
        });
      }
      await this.logScan(record.id, result, ip, userAgent, country ?? undefined);
      return { result };
    }

    // Step 5: Mark as VERIFIED (single-use)
    const country = await this.resolveCountry(ip);
    await this.prisma.$transaction([
      this.prisma.productAuthCode.update({
        where: { id: record.id },
        data: {
          status: AuthCodeStatus.VERIFIED,
          scanCount: { increment: 1 },
          firstVerifiedAt: now,
          firstVerifiedIp: ip,
          firstVerifiedCountry: country,
          lastScannedAt: now,
        },
      }),
      this.prisma.productAuthBatch.update({
        where: { id: record.batch.id },
        data: { verifiedCount: { increment: 1 } },
      }),
    ]);
    await this.logScan(record.id, ScanResult.AUTHENTIC, ip, userAgent, country ?? undefined);
    return { result: ScanResult.AUTHENTIC };
  }

  private async logScan(
    codeId: string,
    result: ScanResult,
    ip?: string,
    userAgent?: string,
    country?: string,
  ) {
    await this.prisma.authScanLog
      .create({ data: { codeId, result, ip, userAgent, country } })
      .catch((e: Error) => this.logger.warn(`scan log failed: ${e.message}`));
  }

  private async resolveCountry(ip?: string): Promise<string | null> {
    if (!ip || ip === "::1" || ip === "127.0.0.1") return null;
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const geoip = require("geoip-lite") as {
        lookup: (ip: string) => { country?: string; city?: string } | null;
      };
      return geoip.lookup(ip)?.country ?? null;
    } catch {
      return null;
    }
  }

  async listBatches(page = 1, limit = 20) {
    const skip = (page - 1) * limit;
    const [data, total] = await Promise.all([
      this.prisma.productAuthBatch.findMany({
        skip,
        take: limit,
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          name: true,
          skuId: true,
          status: true,
          codeCount: true,
          verifiedCount: true,
          flaggedCount: true,
          expiresAt: true,
          createdAt: true,
        },
      }),
      this.prisma.productAuthBatch.count(),
    ]);
    return { data, total, page, limit };
  }

  async getBatch(id: string) {
    const batch = await this.prisma.productAuthBatch.findUnique({
      where: { id },
      include: {
        _count: { select: { codes: true } },
      },
    });
    if (!batch) throw new NotFoundException("Batch not found");
    return batch;
  }

  async expireBatch(id: string) {
    return this.prisma.productAuthBatch.update({
      where: { id },
      data: { status: AuthBatchStatus.EXPIRED },
    });
  }

  async getStats() {
    const [totalBatches, activeBatches, totalCodes, verifiedCodes, flaggedCodes] =
      await Promise.all([
        this.prisma.productAuthBatch.count(),
        this.prisma.productAuthBatch.count({ where: { status: AuthBatchStatus.ACTIVE } }),
        this.prisma.productAuthCode.count(),
        this.prisma.productAuthCode.count({ where: { status: AuthCodeStatus.VERIFIED } }),
        this.prisma.productAuthCode.count({ where: { status: AuthCodeStatus.FLAGGED } }),
      ]);
    return { totalBatches, activeBatches, totalCodes, verifiedCodes, flaggedCodes };
  }

  async getScanLogs(page = 1, limit = 20) {
    const skip = (page - 1) * limit;
    const [data, total] = await Promise.all([
      this.prisma.authScanLog.findMany({
        skip,
        take: limit,
        orderBy: { scannedAt: "desc" },
        include: { code: { select: { batchId: true } } },
      }),
      this.prisma.authScanLog.count(),
    ]);
    return { data, total, page, limit };
  }

  async lookupByCode(code: string) {
    let codeHash: string;
    try {
      codeHash = sha256(hmacCode(code));
    } catch {
      throw new BadRequestException("Invalid code");
    }
    const record = await this.prisma.productAuthCode.findUnique({
      where: { codeHash },
      include: { batch: { select: { id: true, name: true, status: true, expiresAt: true } } },
    });
    if (!record) throw new NotFoundException("Code not found");
    return record;
  }
}
