import { ApiPropertyOptional } from "@nestjs/swagger";
import { Type } from "class-transformer";
import { IsArray, IsDate, IsEnum, IsIn, IsInt, IsOptional, IsString, IsUrl, Max, MaxLength, Min } from "class-validator";
import { ReviewStatus } from "@nutropact/database";
import { PaginationDto } from "../../../common/dto/pagination.dto";

export const REVIEW_SORTS = ["recent", "helpful", "rating_high", "rating_low"] as const;

export class ReviewListQueryDto extends PaginationDto {
  @ApiPropertyOptional({ enum: REVIEW_SORTS }) @IsOptional() @IsIn(REVIEW_SORTS) sort?: (typeof REVIEW_SORTS)[number];
}

export class CreateReviewDto {
  @Type(() => Number) @IsInt() @Min(1) @Max(5) rating!: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(150) title?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000) body?: string;
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @IsArray() @IsUrl({ require_tld: false }, { each: true }) @MaxLength(500, { each: true }) images?: string[];
}

export class AdminReviewsQueryDto extends PaginationDto {
  @ApiPropertyOptional({ enum: ReviewStatus }) @IsOptional() @IsEnum(ReviewStatus) status?: ReviewStatus;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(64) productId?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(5) rating?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() dateFrom?: Date;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() dateTo?: Date;
}

export class ReplyReviewDto { @IsString() @MaxLength(1000) adminReply!: string }
