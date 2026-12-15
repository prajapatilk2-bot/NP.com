import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Type } from "class-transformer";
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsISO8601, IsInt, IsNotEmpty, IsObject, IsOptional, IsString, Matches, MaxLength, Min } from "class-validator";

const ANCHOR_SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export class VisibleOnDto {
  @ApiPropertyOptional() @IsOptional() @IsBoolean() mobile?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() tablet?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() desktop?: boolean;
}

export class UpsertSectionDto {
  @ApiProperty() @IsString() @MaxLength(200) title!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(400) subtitle?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Matches(ANCHOR_SLUG_RE) @MaxLength(80) anchorSlug?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(0) sortOrder?: number;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isVisible?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsObject() visibleOn?: VisibleOnDto;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(32) bgColor?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(32) layout?: string;
  @ApiPropertyOptional({ description: "Array of block objects validated against BlockSchema" }) @IsOptional() @IsArray() blocks?: unknown[];
  @ApiPropertyOptional() @IsOptional() @IsISO8601() publishAt?: string;
  @ApiPropertyOptional() @IsOptional() @IsISO8601() unpublishAt?: string;
}

export class CopySectionsDto {
  @ApiProperty({ description: "Product to copy from" }) @IsString() @IsNotEmpty() @MaxLength(40) fromProductId!: string;
  @ApiProperty({ description: "Live section ids on the source product, copied in their source order", type: [String] })
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @IsString({ each: true }) @MaxLength(40, { each: true }) sectionIds!: string[];
}

export class ReorderSectionsDto {
  @ApiProperty({ description: "Section IDs in the desired order", type: [String] })
  @IsArray()
  @IsString({ each: true })
  ids!: string[];
}

export class CreateTemplateDto {
  @ApiProperty() @IsString() @MaxLength(100) name!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(400) description?: string;
  @ApiProperty({ description: "Array of block objects", type: "array" }) @IsArray() blocks!: unknown[];
}
