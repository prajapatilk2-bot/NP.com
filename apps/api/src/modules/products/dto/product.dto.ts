import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Transform, Type } from "class-transformer";
import { ArrayMaxSize, IsArray, IsBoolean, IsEnum, IsInt, IsNotEmpty, IsNumber, IsObject, IsOptional, IsString, IsUrl, Matches, MaxLength, Min, ValidateNested } from "class-validator";
import { WeightUnit } from "@nutropact/database";
import { PaginationDto } from "../../../common/dto/pagination.dto";

const toBool = ({ value }: { value: unknown }) => (value === "true" || value === true ? true : value === "false" || value === false ? false : value);
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const PRODUCT_SORTS = ["newest", "oldest", "name_asc", "name_desc", "price-asc", "price-desc", "price_asc", "price_desc", "featured"] as const;
export type ProductSort = (typeof PRODUCT_SORTS)[number];

export class ProductQueryDto extends PaginationDto {
  @ApiPropertyOptional() @IsOptional() @IsString() categoryId?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(0) minPrice?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(0) maxPrice?: number;
  @ApiPropertyOptional({ description: "Honoured on admin endpoints only; public listing always returns active products" }) @IsOptional() @Transform(toBool) @IsBoolean() isActive?: boolean;
  @ApiPropertyOptional() @IsOptional() @Transform(toBool) @IsBoolean() isFeatured?: boolean;
  @ApiPropertyOptional({ description: "Matches name or SKU" }) @IsOptional() @IsString() @MaxLength(100) search?: string;
  @ApiPropertyOptional({ enum: PRODUCT_SORTS, default: "newest", description: "price-asc/price-desc sort by the cheapest active variant" }) @IsOptional() @IsEnum(PRODUCT_SORTS) sort?: ProductSort;
}

export class SearchQueryDto extends PaginationDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(100) q!: string;
}

export class ByIdsQueryDto {
  /** Comma-separated product ids, at most 20. */
  @ApiProperty() @IsString() @Matches(/^[A-Za-z0-9_-]{1,40}(,[A-Za-z0-9_-]{1,40}){0,19}$/, { message: "ids must be 1–20 comma-separated product ids" }) ids!: string;
}

export class CreateVariantDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(150) name!: string;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(64) sku!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(64) barcode?: string;
  @ApiProperty() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) price!: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) comparePrice?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) costPrice?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 3 }) @Min(0) weight?: number;
  @ApiPropertyOptional({ enum: WeightUnit }) @IsOptional() @IsEnum(WeightUnit) weightUnit?: WeightUnit;
  @ApiPropertyOptional({ description: "e.g. { flavor: 'Chocolate', size: '1kg' }" }) @IsOptional() @IsObject() attributes?: Record<string, unknown>;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(0) lowStockThreshold?: number;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
}

export class UpdateVariantDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @IsNotEmpty() @MaxLength(150) name?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @IsNotEmpty() @MaxLength(64) sku?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(64) barcode?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) price?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) comparePrice?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) costPrice?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 3 }) @Min(0) weight?: number;
  @ApiPropertyOptional({ enum: WeightUnit }) @IsOptional() @IsEnum(WeightUnit) weightUnit?: WeightUnit;
  @ApiPropertyOptional() @IsOptional() @IsObject() attributes?: Record<string, unknown>;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(0) lowStockThreshold?: number;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
}

export class CreateProductDto {
  @ApiPropertyOptional({ description: "Generated from the name when omitted" }) @IsOptional() @Matches(SLUG, { message: "slug must be lowercase letters, numbers and hyphens" }) @MaxLength(120) slug?: string;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(200) name!: string;
  @ApiPropertyOptional({ description: "Rich-text HTML (Tiptap)" }) @IsOptional() @IsString() @MaxLength(50_000) description?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) shortDescription?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isFeatured?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) metaTitle?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(400) metaDescription?: string;
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @IsArray() @ArrayMaxSize(30) @IsString({ each: true }) tags?: string[];
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) categoryIds?: string[];
  @ApiPropertyOptional({ type: [CreateVariantDto] }) @IsOptional() @IsArray() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => CreateVariantDto) variants?: CreateVariantDto[];
}

export class UpdateProductDto {
  @ApiPropertyOptional() @IsOptional() @Matches(SLUG, { message: "slug must be lowercase letters, numbers and hyphens" }) @MaxLength(120) slug?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @IsNotEmpty() @MaxLength(200) name?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(50_000) description?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) shortDescription?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isFeatured?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) metaTitle?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(400) metaDescription?: string;
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @IsArray() @ArrayMaxSize(30) @IsString({ each: true }) tags?: string[];
  @ApiPropertyOptional({ type: [String], description: "Replaces the full category set when provided" }) @IsOptional() @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) categoryIds?: string[];
}

export class AddImageDto {
  @ApiProperty() @IsUrl({ require_protocol: true, protocols: ["http", "https"] }) @MaxLength(2048) url!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) altText?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(0) sortOrder?: number;
  @ApiPropertyOptional({ description: "Attach the image to a specific variant" }) @IsOptional() @IsString() variantId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(40) mediaId?: string | null;
}

export class ProductImageParamDto {
  @ApiProperty() @IsString() @IsNotEmpty() id!: string;
  @ApiProperty() @IsString() @IsNotEmpty() imageId!: string;
}
export class ProductVariantParamDto {
  @ApiProperty() @IsString() @IsNotEmpty() id!: string;
  @ApiProperty() @IsString() @IsNotEmpty() vid!: string;
}
export class SlugParamDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(150) slug!: string;
}

export class UpdateDimensionsDto {
  @ApiProperty({ description: "cm" }) @Type(() => Number) @IsNumber() @Min(0.1) lengthCm!: number;
  @ApiProperty({ description: "cm" }) @Type(() => Number) @IsNumber() @Min(0.1) widthCm!: number;
  @ApiProperty({ description: "cm" }) @Type(() => Number) @IsNumber() @Min(0.1) heightCm!: number;
  @ApiProperty({ description: "grams (one unit)" }) @Type(() => Number) @IsNumber() @Min(1) weightGrams!: number;
}
