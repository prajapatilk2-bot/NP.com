import { ApiPropertyOptional } from "@nestjs/swagger";
import { Type } from "class-transformer";
import { IsBoolean, IsDate, IsEnum, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength } from "class-validator";
import { MessageStatus } from "@nutropact/database";
import { PaginationDto } from "../../../common/dto/pagination.dto";

export class WhatsAppTestDto {
  @IsString() @MinLength(8) @MaxLength(20) phone!: string;
  @IsString() @MaxLength(100) templateName!: string;
}
export class WhatsAppMessagesQueryDto extends PaginationDto {
  @ApiPropertyOptional({ enum: MessageStatus }) @IsOptional() @IsEnum(MessageStatus) status?: MessageStatus;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(40) templateId?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() dateFrom?: Date;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() dateTo?: Date;
}
export class CreateTemplateDto {
  @IsString() @MinLength(2) @MaxLength(100) name!: string;
  @IsString() @MinLength(2) @MaxLength(100) templateId!: string;
  @IsOptional() @IsString() @MaxLength(10) language?: string;
  @IsIn(["TRANSACTIONAL", "MARKETING", "OTP"]) category!: "TRANSACTIONAL" | "MARKETING" | "OTP";
  @IsOptional() @IsString() @MaxLength(200) headerText?: string;
  @IsString() @MinLength(1) @MaxLength(1024) bodyText!: string;
  @IsOptional() @IsString() @MaxLength(100) footerText?: string;
  @Type(() => Number) @IsInt() @Min(0) @Max(10) paramCount!: number;
}
export class UpdateTemplateDto {
  @IsOptional() @IsString() @MaxLength(100) templateId?: string;
  @IsOptional() @IsString() @MaxLength(10) language?: string;
  @IsOptional() @IsString() @MaxLength(200) headerText?: string;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(1024) bodyText?: string;
  @IsOptional() @IsString() @MaxLength(100) footerText?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(10) paramCount?: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
export class IdParamDto { @IsString() @MaxLength(40) id!: string }
