import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Transform, Type } from "class-transformer";
import { ArrayMaxSize, ArrayUnique, IsArray, IsBoolean, IsDate, IsEnum, IsInt, IsNotEmpty, IsNumber, IsObject, IsOptional, IsString, Matches, Max, MaxLength, Min } from "class-validator";
import { AdPlatform, AttributionModel, CampaignObjective, CampaignStatus, CreativeStatus, CreativeType } from "@nutropact/database";
import { PaginationDto } from "../../../common/dto/pagination.dto";

/** Absolute http(s) URL or a site-relative path. */
const URL_OR_PATH = /^(https?:\/\/\S+|\/\S*)$/;
const urlMsg = { message: "must be an http(s) URL or a path starting with /" };
const trim = ({ value }: { value: unknown }) => (typeof value === "string" ? value.trim() : value);
const emptyToUndef = ({ value }: { value: unknown }) => (value === "" ? undefined : value);

export class CreateCreativeDto {
  @ApiProperty() @Transform(trim) @IsString() @IsNotEmpty() @MaxLength(150) name!: string;
  @ApiProperty({ enum: CreativeType }) @IsEnum(CreativeType) type!: CreativeType;
  @ApiPropertyOptional({ enum: CreativeStatus }) @IsOptional() @IsEnum(CreativeStatus) status?: CreativeStatus;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) headline?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000) body?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(60) cta?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndef) @Matches(URL_OR_PATH, urlMsg) @MaxLength(2048) imageUrl?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndef) @Matches(URL_OR_PATH, urlMsg) @MaxLength(2048) videoUrl?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndef) @Matches(URL_OR_PATH, urlMsg) @MaxLength(2048) thumbnailUrl?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndef) @IsString() @MaxLength(64) productId?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndef) @IsString() @MaxLength(64) categoryId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) targetAudienceDescription?: string;
  @ApiPropertyOptional({ description: "Coupon id" }) @IsOptional() @Transform(emptyToUndef) @IsString() @MaxLength(64) offerId?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndef) @Matches(URL_OR_PATH, urlMsg) @MaxLength(2048) landingPageUrl?: string;
  @ApiPropertyOptional({ enum: AdPlatform, isArray: true }) @IsOptional() @IsArray() @ArrayUnique() @IsEnum(AdPlatform, { each: true }) platforms?: AdPlatform[];
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
  @ApiPropertyOptional({ minimum: 1, maximum: 100 }) @IsOptional() @IsInt() @Min(1) @Max(100) priority?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() startsAt?: Date;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() endsAt?: Date;
}

/** PATCH: every field optional; nullable fields can be cleared with null. Performance counters are never accepted. */
export class UpdateCreativeDto {
  @ApiPropertyOptional() @IsOptional() @Transform(trim) @IsString() @IsNotEmpty() @MaxLength(150) name?: string;
  @ApiPropertyOptional({ enum: CreativeType }) @IsOptional() @IsEnum(CreativeType) type?: CreativeType;
  @ApiPropertyOptional({ enum: CreativeStatus }) @IsOptional() @IsEnum(CreativeStatus) status?: CreativeStatus;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) headline?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000) body?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(60) cta?: string | null;
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndef) @Matches(URL_OR_PATH, urlMsg) @MaxLength(2048) imageUrl?: string | null;
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndef) @Matches(URL_OR_PATH, urlMsg) @MaxLength(2048) videoUrl?: string | null;
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndef) @Matches(URL_OR_PATH, urlMsg) @MaxLength(2048) thumbnailUrl?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(64) productId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(64) categoryId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) targetAudienceDescription?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(64) offerId?: string | null;
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndef) @Matches(URL_OR_PATH, urlMsg) @MaxLength(2048) landingPageUrl?: string | null;
  @ApiPropertyOptional({ enum: AdPlatform, isArray: true }) @IsOptional() @IsArray() @ArrayUnique() @IsEnum(AdPlatform, { each: true }) platforms?: AdPlatform[];
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) @Max(100) priority?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() startsAt?: Date | null;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() endsAt?: Date | null;
}

export class CreativeQueryDto extends PaginationDto {
  @ApiPropertyOptional({ enum: CreativeStatus }) @IsOptional() @IsEnum(CreativeStatus) status?: CreativeStatus;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(64) productId?: string;
  @ApiPropertyOptional({ enum: AdPlatform }) @IsOptional() @IsEnum(AdPlatform) platform?: AdPlatform;
  @ApiPropertyOptional({ enum: CreativeType }) @IsOptional() @IsEnum(CreativeType) type?: CreativeType;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) search?: string;
}

export class CreateCampaignDto {
  @ApiProperty() @Transform(trim) @IsString() @IsNotEmpty() @MaxLength(150) name!: string;
  @ApiProperty({ enum: CampaignObjective }) @IsEnum(CampaignObjective) objective!: CampaignObjective;
  @ApiPropertyOptional({ enum: [CampaignStatus.DRAFT, CampaignStatus.SCHEDULED], description: "ACTIVE / PAUSED are set with the activate / pause endpoints" }) @IsOptional() @IsEnum(CampaignStatus) status?: CampaignStatus;
  @ApiPropertyOptional() @IsOptional() @Transform(emptyToUndef) @IsString() @MaxLength(64) segmentId?: string;
  @ApiPropertyOptional({ description: "Ad-hoc segment rules (same shape as segment rules) when no segment is chosen" }) @IsOptional() @IsObject() audienceRules?: Record<string, unknown>;
  @ApiPropertyOptional() @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) dailyBudget?: number;
  @ApiPropertyOptional() @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) totalBudget?: number;
  @ApiPropertyOptional({ enum: AdPlatform, isArray: true }) @IsOptional() @IsArray() @ArrayUnique() @IsEnum(AdPlatform, { each: true }) platforms?: AdPlatform[];
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() startsAt?: Date;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() endsAt?: Date;
  @ApiPropertyOptional({ default: 10 }) @IsOptional() @IsInt() @Min(1) @Max(1000) maxImpressionsPerUser?: number;
  @ApiPropertyOptional({ default: 7 }) @IsOptional() @IsInt() @Min(1) @Max(365) frequencyWindowDays?: number;
  @ApiPropertyOptional({ enum: AttributionModel }) @IsOptional() @IsEnum(AttributionModel) attributionModel?: AttributionModel;
  @ApiPropertyOptional({ default: 7 }) @IsOptional() @IsInt() @Min(1) @Max(90) attributionWindowDays?: number;
  @ApiPropertyOptional({ type: [String], description: "Ordered creative ids" }) @IsOptional() @IsArray() @ArrayMaxSize(50) @ArrayUnique() @IsString({ each: true }) creativeIds?: string[];
}

export class UpdateCampaignDto {
  @ApiPropertyOptional() @IsOptional() @Transform(trim) @IsString() @IsNotEmpty() @MaxLength(150) name?: string;
  @ApiPropertyOptional({ enum: CampaignObjective }) @IsOptional() @IsEnum(CampaignObjective) objective?: CampaignObjective;
  @ApiPropertyOptional({ enum: CampaignStatus }) @IsOptional() @IsEnum(CampaignStatus) status?: CampaignStatus;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(64) segmentId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsObject() audienceRules?: Record<string, unknown>;
  @ApiPropertyOptional() @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) dailyBudget?: number | null;
  @ApiPropertyOptional() @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) totalBudget?: number | null;
  @ApiPropertyOptional({ enum: AdPlatform, isArray: true }) @IsOptional() @IsArray() @ArrayUnique() @IsEnum(AdPlatform, { each: true }) platforms?: AdPlatform[];
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() startsAt?: Date | null;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() endsAt?: Date | null;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) @Max(1000) maxImpressionsPerUser?: number;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) @Max(365) frequencyWindowDays?: number;
  @ApiPropertyOptional({ enum: AttributionModel }) @IsOptional() @IsEnum(AttributionModel) attributionModel?: AttributionModel;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) @Max(90) attributionWindowDays?: number;
  @ApiPropertyOptional({ type: [String], description: "Replaces the attached creatives; array order = sortOrder" }) @IsOptional() @IsArray() @ArrayMaxSize(50) @ArrayUnique() @IsString({ each: true }) creativeIds?: string[];
}

export class CampaignQueryDto extends PaginationDto {
  @ApiPropertyOptional({ enum: CampaignStatus }) @IsOptional() @IsEnum(CampaignStatus) status?: CampaignStatus;
  @ApiPropertyOptional({ enum: CampaignObjective }) @IsOptional() @IsEnum(CampaignObjective) objective?: CampaignObjective;
  @ApiPropertyOptional({ enum: AdPlatform }) @IsOptional() @IsEnum(AdPlatform) platform?: AdPlatform;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(64) segmentId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) search?: string;
}

export class ExcludeCustomerDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @IsNotEmpty() @MaxLength(64) customerId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @IsNotEmpty() @MaxLength(64) anonymousId?: string;
  @ApiProperty({ example: "manual" }) @IsString() @IsNotEmpty() @MaxLength(100) reason!: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() expiresAt?: Date;
}

export class SelectCreativeQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(64) customerId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(64) anonymousId?: string;
  @ApiProperty({ enum: AdPlatform }) @IsEnum(AdPlatform) platform!: AdPlatform;
}

export class AttributionQueryDto extends PaginationDto {
  @ApiPropertyOptional({ enum: AdPlatform }) @IsOptional() @IsEnum(AdPlatform) platform?: AdPlatform;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(64) campaignId?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() dateFrom?: Date;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() dateTo?: Date;
}

export class SyncParamDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(64) segmentId!: string;
  @ApiProperty({ enum: AdPlatform }) @IsEnum(AdPlatform) platform!: AdPlatform;
}

export class SegmentIdParamDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(64) segmentId!: string;
}
