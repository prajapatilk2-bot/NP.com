import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Transform, Type } from "class-transformer";
import { IsDate, IsEmail, IsIn, IsIP, IsOptional, IsString, MaxLength } from "class-validator";
import { PaginationDto } from "../../../common/dto/pagination.dto";

const lower = ({ value }: { value: unknown }) => (typeof value === "string" ? value.trim().toLowerCase() : value);

export class AuditLogQuery extends PaginationDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(64) event?: string;
  @ApiPropertyOptional({ enum: ["INFO", "WARN", "CRITICAL"] }) @IsOptional() @IsIn(["INFO", "WARN", "CRITICAL"]) severity?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(255) actor?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() dateFrom?: Date;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() dateTo?: Date;
}

export class UnlockAccountDto {
  @ApiProperty() @Transform(lower) @IsEmail() @MaxLength(254) email!: string;
}

export class UnblockIpDto {
  @ApiProperty() @IsIP() ip!: string;
}

export class TotpCodeDto {
  @ApiProperty({ example: "123456" }) @IsString() @MaxLength(10) code!: string;
}

export class DashboardQuery {
  @ApiPropertyOptional({ enum: ["INFO", "WARN", "CRITICAL"] }) @IsOptional() @IsIn(["INFO", "WARN", "CRITICAL"]) severity?: string;
}
