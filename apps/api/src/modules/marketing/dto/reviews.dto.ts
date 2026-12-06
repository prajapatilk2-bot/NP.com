import { ApiPropertyOptional } from "@nestjs/swagger";
import { Type } from "class-transformer";
import { ArrayMaxSize, IsArray, IsDate, IsEnum, IsIn, IsInt, IsOptional, IsString, IsUrl, Matches, Max, MaxLength, Min } from "class-validator";
import { ReviewStatus } from "@nutropact/database";
import { PaginationDto } from "../../../common/dto/pagination.dto";

/** Image URLs must end with an image extension (optionally followed by a query string). Linear-time regex (no nested quantifiers). */
export const IMAGE_URL_REGEX = /\.(?:jpe?g|png|webp|gif|avif)(?:\?[^\s]*)?$/i;

export const REVIEW_SORTS = ["recent", "helpful", "rating_high", "rating_low"] as const;

export class ReviewListQueryDto extends PaginationDto {
  @ApiPropertyOptional({ enum: REVIEW_SORTS }) @IsOptional() @IsIn(REVIEW_SORTS) sort?: (typeof REVIEW_SORTS)[number];
}

export class CreateReviewDto {
  @Type(() => Number) @IsInt() @Min(1) @Max(5) rating!: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(255) title?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(5000) body?: string;
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @IsArray() @ArrayMaxSize(10) @IsUrl({ require_tld: false, require_protocol: true }, { each: true }) @Matches(IMAGE_URL_REGEX, { each: true, message: "each image must be a URL ending in jpg, jpeg, png, webp, gif or avif" }) @MaxLength(2000, { each: true }) images?: string[];
}

export class AdminReviewsQueryDto extends PaginationDto {
  @ApiPropertyOptional({ enum: ReviewStatus }) @IsOptional() @IsEnum(ReviewStatus) status?: ReviewStatus;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(64) productId?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(5) rating?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() dateFrom?: Date;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() dateTo?: Date;
}

export class ReplyReviewDto { @IsString() @MaxLength(1000) adminReply!: string }
