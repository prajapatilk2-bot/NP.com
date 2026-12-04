import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Transform, Type } from "class-transformer";
import { IsBoolean, IsDate, IsEnum, IsIn, IsInt, IsNotEmpty, IsObject, IsOptional, IsString, Matches, Max, MaxLength, Min } from "class-validator";
import { VisitorEventType } from "@nutropact/database";
import { PaginationDto } from "../../../common/dto/pagination.dto";

export class IngestEventDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(64) anonymousId!: string;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(64) sessionId!: string;
  @ApiProperty({ enum: VisitorEventType }) @IsEnum(VisitorEventType) eventType!: VisitorEventType;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(2048) pageUrl!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(64) productId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(64) orderId?: string;
  @ApiPropertyOptional({ description: "Deduplication id shared with the browser pixels" }) @IsOptional() @IsString() @Matches(/^[\w.:\-]{1,128}$/) eventId?: string;
  @ApiPropertyOptional() @IsOptional() @IsObject() properties?: Record<string, unknown>;
  @ApiProperty({ description: "Visitor's analytics-consent state. When false, no IP hash / user agent / customer link is stored." }) @IsBoolean() consentGiven!: boolean;
}

export class EventsQueryDto extends PaginationDto {
  @ApiPropertyOptional({ enum: VisitorEventType }) @IsOptional() @IsEnum(VisitorEventType) eventType?: VisitorEventType;
  @ApiPropertyOptional() @IsOptional() @IsString() anonymousId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() sessionId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() customerId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() productId?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() dateFrom?: Date;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() dateTo?: Date;
}

const toBool = ({ value }: { value: unknown }) => (value === "true" || value === true ? true : value === "false" || value === false ? false : undefined);

export class SessionsQueryDto extends PaginationDto {
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() dateFrom?: Date;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() dateTo?: Date;
  @ApiPropertyOptional() @IsOptional() @Transform(toBool) @IsBoolean() isConverted?: boolean;
  @ApiPropertyOptional({ enum: ["mobile", "tablet", "desktop"] }) @IsOptional() @IsIn(["mobile", "tablet", "desktop"]) deviceType?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(toBool) @IsBoolean() hasCustomer?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(64) customerId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(64) anonymousId?: string;
}

export class PeriodQueryDto {
  @ApiPropertyOptional({ enum: ["7d", "30d", "90d", "365d"], default: "30d" }) @IsOptional() @IsIn(["7d", "30d", "90d", "365d"]) period: "7d" | "30d" | "90d" | "365d" = "30d";
}

export class RevenueQueryDto extends PeriodQueryDto {
  @ApiPropertyOptional({ enum: ["day", "week", "month"], default: "day" }) @IsOptional() @IsIn(["day", "week", "month"]) groupBy: "day" | "week" | "month" = "day";
}

export class TopProductsQueryDto {
  @ApiPropertyOptional({ enum: ["7d", "30d"], default: "30d" }) @IsOptional() @IsIn(["7d", "30d"]) period: "7d" | "30d" = "30d";
  @ApiPropertyOptional({ enum: ["views", "purchases", "revenue"], default: "views" }) @IsOptional() @IsIn(["views", "purchases", "revenue"]) metric: "views" | "purchases" | "revenue" = "views";
  @ApiPropertyOptional({ default: 10 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50) limit: number = 10;
}

export class TrafficQueryDto {
  @ApiPropertyOptional({ enum: ["7d", "30d"], default: "30d" }) @IsOptional() @IsIn(["7d", "30d"]) period: "7d" | "30d" = "30d";
}

export class AnonymousIdParamDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(64) anonymousId!: string;
}

export class JourneyQueryDto {
  @ApiPropertyOptional({ default: 50 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit: number = 50;
  @ApiPropertyOptional({ description: "Return items older than this ISO timestamp (from nextBefore)" }) @IsOptional() @Type(() => Date) @IsDate() before?: Date;
}
