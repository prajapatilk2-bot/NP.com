import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import type { Request } from "express";
import { ADMIN_READ, ADMIN_WRITE } from "../../common/constants/roles";
import { Public } from "../../common/decorators/public.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { RateLimit, RateLimitGuard } from "../../common/guards/rate-limit.guard";
import { ProductAuthService } from "./product-auth.service";
import { GenerateBatchDto, VerifyCodeDto } from "./product-auth.dto";

@Controller("admin/product-auth")
export class AdminProductAuthController {
  constructor(private readonly service: ProductAuthService) {}

  @Get("stats")
  @Roles(...ADMIN_READ)
  stats() {
    return this.service.getStats();
  }

  @Get("batches")
  @Roles(...ADMIN_READ)
  listBatches(@Query("page") page = "1", @Query("limit") limit = "20") {
    return this.service.listBatches(+page, +limit);
  }

  @Get("batches/:id")
  @Roles(...ADMIN_READ)
  getBatch(@Param("id") id: string) {
    return this.service.getBatch(id);
  }

  @Post("batches")
  @Roles(...ADMIN_WRITE)
  generateBatch(@Body() dto: GenerateBatchDto) {
    return this.service.generateBatch(dto);
  }

  @Delete("batches/:id/expire")
  @Roles(...ADMIN_WRITE)
  @HttpCode(200)
  expireBatch(@Param("id") id: string) {
    return this.service.expireBatch(id);
  }

  @Get("scan-logs")
  @Roles(...ADMIN_READ)
  getScanLogs(@Query("page") page = "1", @Query("limit") limit = "20") {
    return this.service.getScanLogs(+page, +limit);
  }

  @Get("lookup")
  @Roles(...ADMIN_READ)
  lookup(@Query("code") code: string) {
    return this.service.lookupByCode(code);
  }
}

@Public()
@Controller("public/product-auth")
@UseGuards(RateLimitGuard)
export class PublicProductAuthController {
  constructor(private readonly service: ProductAuthService) {}

  @Post("verify")
  @HttpCode(200)
  @RateLimit({ limit: 10, windowMs: 60_000, bucket: "product-auth-verify" })
  verify(@Body() dto: VerifyCodeDto, @Req() req: Request) {
    const ip = (req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim() ?? req.ip;
    const ua = req.headers["user-agent"];
    return this.service.verify(dto, ip, ua);
  }
}
