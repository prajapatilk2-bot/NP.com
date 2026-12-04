import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Transform, Type } from "class-transformer";
import { IsBoolean, IsInt, IsNotEmpty, IsObject, IsOptional, IsString, MaxLength, NotEquals } from "class-validator";
import { PaginationDto } from "../../../common/dto/pagination.dto";

const toBool = ({ value }: { value: unknown }) => (value === "true" || value === true ? true : value === "false" || value === false ? false : value);

export class InventoryQueryDto extends PaginationDto {
  @ApiPropertyOptional() @IsOptional() @Transform(toBool) @IsBoolean() lowStock?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsString() warehouseId?: string;
  @ApiPropertyOptional({ description: "Search product name / variant name / SKU" }) @IsOptional() @IsString() @MaxLength(100) search?: string;
}

export class AdjustStockDto {
  @ApiProperty() @IsString() @IsNotEmpty() warehouseId!: string;
  @ApiProperty({ description: "Signed change, e.g. +50 or -3. Must not be 0." }) @Type(() => Number) @IsInt() @NotEquals(0) adjustment!: number;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(500) reason!: string;
}

export class CreateWarehouseDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(150) name!: string;
  @ApiPropertyOptional({ description: "Free-form address JSON" }) @IsOptional() @IsObject() address?: Record<string, unknown>;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
}

export class UpdateWarehouseDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @IsNotEmpty() @MaxLength(150) name?: string;
  @ApiPropertyOptional() @IsOptional() @IsObject() address?: Record<string, unknown>;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
}
