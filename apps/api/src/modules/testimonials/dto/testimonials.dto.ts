import { ApiPropertyOptional } from "@nestjs/swagger";
import { Type } from "class-transformer";
import { ArrayMaxSize, ArrayNotEmpty, IsArray, IsEnum, IsInt, IsOptional, IsString, Max, MaxLength, Min } from "class-validator";
import { TestimonialSource, TestimonialStatus, TestimonialType } from "@nutropact/database";
import { PaginationDto } from "../../../common/dto/pagination.dto";

export class CreateTestimonialDto {
  @ApiPropertyOptional({ enum: TestimonialType }) @IsOptional() @IsEnum(TestimonialType) type?: TestimonialType;
  @IsString() @MaxLength(120) customerName!: string;
  @IsOptional() @IsString() @MaxLength(120) customerHandle?: string;
  @IsOptional() @IsString() @MaxLength(120) customerLocation?: string;
  @IsOptional() @IsString() @MaxLength(2000) customerAvatarUrl?: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(5) rating!: number;
  @IsOptional() @IsString() @MaxLength(255) title?: string;
  @IsOptional() @IsString() @MaxLength(5000) body?: string;
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @IsArray() @ArrayMaxSize(8) @IsString({ each: true }) @MaxLength(2000, { each: true }) imageUrls?: string[];
  @IsOptional() @IsString() @MaxLength(2000) videoUrl?: string;
  @IsOptional() @IsString() @MaxLength(2000) videoThumbnailUrl?: string;
  @IsOptional() @IsString() @MaxLength(64) productId?: string;
  @IsOptional() @IsString() @MaxLength(1000) adminNote?: string;
  @ApiPropertyOptional({ enum: TestimonialStatus }) @IsOptional() @IsEnum(TestimonialStatus) status?: TestimonialStatus;
}

/** Partial update. `null` clears an optional field (productId, videoUrl, …). */
export class UpdateTestimonialDto {
  @IsOptional() @IsEnum(TestimonialType) type?: TestimonialType;
  @IsOptional() @IsString() @MaxLength(120) customerName?: string;
  @IsOptional() @IsString() @MaxLength(120) customerHandle?: string | null;
  @IsOptional() @IsString() @MaxLength(120) customerLocation?: string | null;
  @IsOptional() @IsString() @MaxLength(2000) customerAvatarUrl?: string | null;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(5) rating?: number;
  @IsOptional() @IsString() @MaxLength(255) title?: string | null;
  @IsOptional() @IsString() @MaxLength(5000) body?: string | null;
  @IsOptional() @IsArray() @ArrayMaxSize(8) @IsString({ each: true }) @MaxLength(2000, { each: true }) imageUrls?: string[];
  @IsOptional() @IsString() @MaxLength(2000) videoUrl?: string | null;
  @IsOptional() @IsString() @MaxLength(2000) videoThumbnailUrl?: string | null;
  @IsOptional() @IsString() @MaxLength(64) productId?: string | null;
  @IsOptional() @IsString() @MaxLength(1000) adminNote?: string | null;
  @IsOptional() @IsEnum(TestimonialStatus) status?: TestimonialStatus;
  @IsOptional() @Type(() => Number) @IsInt() @Min(-1000) @Max(1000) homepagePriority?: number;
}

export class AdminTestimonialsQueryDto extends PaginationDto {
  @IsOptional() @IsEnum(TestimonialStatus) status?: TestimonialStatus;
  @IsOptional() @IsEnum(TestimonialType) type?: TestimonialType;
  @IsOptional() @IsEnum(TestimonialSource) source?: TestimonialSource;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(5) rating?: number;
  @IsOptional() @IsString() @MaxLength(64) productId?: string;
  @IsOptional() @IsString() @MaxLength(100) q?: string;
}

export class PublicTestimonialsQueryDto extends PaginationDto {
  @IsOptional() @IsEnum(TestimonialType) type?: TestimonialType;
  @IsOptional() @IsString() @MaxLength(64) productId?: string;
}

export class BulkApproveDto {
  @IsOptional() @IsArray() @ArrayMaxSize(500) @IsString({ each: true }) @MaxLength(64, { each: true }) ids?: string[];
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(5) minRating?: number;
}

export class BulkIdsDto {
  @IsArray() @ArrayNotEmpty() @ArrayMaxSize(500) @IsString({ each: true }) @MaxLength(64, { each: true }) ids!: string[];
}

export class CsvTextDto {
  @IsOptional() @IsString() @MaxLength(1_000_000) csvText?: string;
}
