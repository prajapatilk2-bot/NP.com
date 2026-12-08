import { ApiProperty, ApiPropertyOptional, PartialType } from "@nestjs/swagger";
import { Type } from "class-transformer";
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsBoolean, IsIn, IsInt, IsNotEmpty, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min } from "class-validator";
import { AdPlatform } from "@nutropact/database";
import { PaginationDto } from "../../../common/dto/pagination.dto";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const PLATFORMS = [AdPlatform.META, AdPlatform.GOOGLE, AdPlatform.TIKTOK, AdPlatform.PINTEREST];
const METRICS = ["roas", "roi", "cpa", "poas", "mer", "acos"];

export class RoasRangeDto {
  @ApiProperty({ example: "2026-12-01" }) @Matches(DATE, { message: "from must be YYYY-MM-DD" }) from!: string;
  @ApiProperty({ example: "2026-12-07" }) @Matches(DATE, { message: "to must be YYYY-MM-DD" }) to!: string;
}

export class RoasQueryDto extends RoasRangeDto {
  @ApiPropertyOptional({ enum: PLATFORMS }) @IsOptional() @IsIn(PLATFORMS) platform?: AdPlatform;
  @ApiPropertyOptional({ enum: ["day", "week", "month"], default: "day" }) @IsOptional() @IsIn(["day", "week", "month"]) groupBy: "day" | "week" | "month" = "day";
  @ApiPropertyOptional({ description: "Platform campaign id" }) @IsOptional() @IsString() @MaxLength(64) campaignId?: string;
}

export class RoasCampaignsQueryDto extends PaginationDto {
  @ApiProperty() @Matches(DATE, { message: "from must be YYYY-MM-DD" }) from!: string;
  @ApiProperty() @Matches(DATE, { message: "to must be YYYY-MM-DD" }) to!: string;
  @ApiPropertyOptional({ enum: PLATFORMS }) @IsOptional() @IsIn(PLATFORMS) platform?: AdPlatform;
  @ApiPropertyOptional({ enum: ["spend", "revenue", "roas", "poas", "cpa", "orders", "name"], default: "spend" }) @IsOptional() @IsIn(["spend", "revenue", "roas", "poas", "cpa", "orders", "name"]) sortBy: "spend" | "revenue" | "roas" | "poas" | "cpa" | "orders" | "name" = "spend";
  @ApiPropertyOptional({ enum: ["asc", "desc"], default: "desc" }) @IsOptional() @IsIn(["asc", "desc"]) dir: "asc" | "desc" = "desc";
}

export class RoasSyncDto {
  @ApiPropertyOptional({ description: "UTC day, defaults to yesterday" }) @IsOptional() @Matches(DATE, { message: "date must be YYYY-MM-DD" }) date?: string;
}

export class CreateAlertRuleDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(120) name!: string;
  @ApiProperty({ enum: METRICS }) @IsIn(METRICS) metric!: string;
  @ApiPropertyOptional({ enum: PLATFORMS, description: "Omit for all platforms" }) @IsOptional() @IsIn(PLATFORMS) platform?: AdPlatform;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(64) campaignId?: string;
  @ApiProperty({ enum: ["BELOW", "ABOVE"] }) @IsIn(["BELOW", "ABOVE"]) condition!: "BELOW" | "ABOVE";
  @ApiProperty({ description: "roi and acos in percent, cpa in rupees, others as a multiple (e.g. 2.5 = 2.5x)" }) @Type(() => Number) @IsNumber({ allowNaN: false, allowInfinity: false }) @Min(-1_000_000) @Max(1_000_000) threshold!: number;
  @ApiPropertyOptional({ default: 1, description: "Defaults to 1 on create" }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(30) windowDays?: number;
  @ApiProperty({ enum: ["email", "whatsapp"], isArray: true }) @IsArray() @ArrayMinSize(1) @ArrayUnique() @IsIn(["email", "whatsapp"], { each: true }) channels!: string[];
  @ApiProperty({ description: "Email addresses and/or WhatsApp numbers" }) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(10) @IsString({ each: true }) @MaxLength(120, { each: true }) recipients!: string[];
  @ApiPropertyOptional({ default: 24, description: "Defaults to 24 on create" }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(168) cooldownHours?: number;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
}

export class UpdateAlertRuleDto extends PartialType(CreateAlertRuleDto) {}
