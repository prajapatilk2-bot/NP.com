import { ApiPropertyOptional } from "@nestjs/swagger";
import { Type } from "class-transformer";
import { IsDate, IsEnum, IsIn, IsOptional } from "class-validator";
import { AdPlatform, IntegrationEventStatus } from "@nutropact/database";
import { PaginationDto } from "../../../common/dto/pagination.dto";

export const PLATFORM_PARAMS = ["meta", "google", "tiktok", "pinterest"] as const;
export class PlatformParamDto {
  @IsIn(PLATFORM_PARAMS) platform!: (typeof PLATFORM_PARAMS)[number];
}

export class IntegrationEventsQueryDto extends PaginationDto {
  @ApiPropertyOptional({ enum: AdPlatform }) @IsOptional() @IsEnum(AdPlatform) platform?: AdPlatform;
  @ApiPropertyOptional({ enum: IntegrationEventStatus }) @IsOptional() @IsEnum(IntegrationEventStatus) status?: IntegrationEventStatus;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() dateFrom?: Date;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() dateTo?: Date;
}
