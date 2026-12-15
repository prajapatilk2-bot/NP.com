import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from "@nestjs/common";
import { ADMIN_READ, ADMIN_WRITE } from "../../common/constants/roles";
import { Public } from "../../common/decorators/public.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { BirthdayAutomationService } from "./birthday-automation.service";
import { ConfirmGiftDto, UpdateBirthdayConfigDto } from "./birthday-automation.dto";
import { BirthdayGiftStatus } from "@nutropact/database";

@Controller("admin/birthday")
export class AdminBirthdayController {
  constructor(private readonly service: BirthdayAutomationService) {}

  @Get("config")
  @Roles(...ADMIN_READ)
  getConfig() {
    return this.service.getConfig();
  }

  @Put("config")
  @Roles(...ADMIN_WRITE)
  upsertConfig(@Body() dto: UpdateBirthdayConfigDto) {
    return this.service.upsertConfig(dto);
  }

  @Get("upcoming")
  @Roles(...ADMIN_READ)
  upcoming(@Query("days") days = "14") {
    return this.service.getUpcomingBirthdays(+days);
  }

  @Get("orders")
  @Roles(...ADMIN_READ)
  orders(
    @Query("page") page = "1",
    @Query("limit") limit = "20",
    @Query("status") status?: BirthdayGiftStatus,
  ) {
    return this.service.getGiftOrders(+page, +limit, status);
  }

  @Patch("orders/:id/skip")
  @Roles(...ADMIN_WRITE)
  @HttpCode(200)
  skip(@Param("id") id: string) {
    return this.service.skipOrder(id);
  }

  @Post("trigger-scan")
  @Roles(...ADMIN_WRITE)
  @HttpCode(200)
  triggerScan() {
    return this.service.triggerDailyScan();
  }
}

@Public()
@Controller("public/birthday")
export class PublicBirthdayController {
  constructor(private readonly service: BirthdayAutomationService) {}

  @Get("confirm-info")
  getConfirmInfo(@Query("token") token: string) {
    return this.service.getConfirmInfo(token);
  }

  @Post("confirm")
  @HttpCode(200)
  confirm(@Body() dto: ConfirmGiftDto) {
    return this.service.confirmGiftOrder(dto);
  }
}
