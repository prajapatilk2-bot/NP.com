import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Transform, Type } from "class-transformer";
import { IsBoolean, IsDate, IsEnum, IsNotEmpty, IsObject, IsOptional, IsString, MaxLength } from "class-validator";
import { VisitorEventType } from "@nutropact/database";
import { PaginationDto } from "../../../common/dto/pagination.dto";

export class IngestEventDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(64) anonymousId!: string;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(64) sessionId!: string;
  @ApiProperty({ enum: VisitorEventType }) @IsEnum(VisitorEventType) eventType!: VisitorEventType;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(2048) pageUrl!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(64) productId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(64) orderId?: string;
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
