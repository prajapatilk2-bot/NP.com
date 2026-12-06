import { ApiPropertyOptional, PartialType } from "@nestjs/swagger";
import { Type } from "class-transformer";
import { ArrayMaxSize, IsArray, IsDate, IsEnum, IsIn, IsObject, IsOptional, IsString, Matches, MaxLength, ValidateNested } from "class-validator";
import { BlogPostStatus } from "@nutropact/database";
import { PaginationDto } from "../../../common/dto/pagination.dto";

export class BlogListQueryDto extends PaginationDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(60) tag?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) search?: string;
}
export class AdminBlogQueryDto extends BlogListQueryDto {
  @ApiPropertyOptional({ enum: BlogPostStatus }) @IsOptional() @IsEnum(BlogPostStatus) status?: BlogPostStatus;
}

export class FaqItemDto { @IsString() @MaxLength(300) question!: string; @IsString() @MaxLength(3000) answer!: string }

export class CreateBlogDto {
  @IsString() @MaxLength(200) title!: string;
  @IsOptional() @IsString() @MaxLength(255) @Matches(/^[a-z0-9-]+$/, { message: "slug may only contain lowercase letters, digits and hyphens" }) slug?: string;
  @IsOptional() @IsString() @MaxLength(300) excerpt?: string;
  @IsOptional() @IsObject() content?: Record<string, unknown>;
  @IsOptional() @IsString() @MaxLength(500_000) contentHtml?: string;
  @IsOptional() @IsString() @MaxLength(2000) coverImage?: string;
  @IsOptional() @IsEnum(BlogPostStatus) status?: BlogPostStatus;
  @IsOptional() @Type(() => Date) @IsDate() publishedAt?: Date;
  @IsOptional() @IsString() @MaxLength(100) authorName?: string;
  @IsOptional() @IsString() @MaxLength(2000) authorAvatarUrl?: string;
  @IsOptional() @IsString() @MaxLength(120) metaTitle?: string;
  @IsOptional() @IsString() @MaxLength(320) metaDescription?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(30) @ValidateNested({ each: true }) @Type(() => FaqItemDto) faqItems?: FaqItemDto[];
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) @MaxLength(40, { each: true }) tags?: string[];
  @IsOptional() @IsString() @MaxLength(50) source?: string;
  @IsOptional() @IsString() @MaxLength(500) sourceUrl?: string;
}
export class UpdateBlogDto extends PartialType(CreateBlogDto) {}

export class ImportBlogDto {
  @IsIn(["notion", "wordpress", "markdown"]) source!: "notion" | "wordpress" | "markdown";
  @IsOptional() @IsString() @MaxLength(1_000_000) content?: string;
  @IsOptional() @IsString() @MaxLength(1000) url?: string;
  @IsOptional() @IsString() @MaxLength(200) notionApiKey?: string;
  @IsOptional() @IsString() @MaxLength(100) notionPageId?: string;
}
export class ImportPreviewDto {
  @IsIn(["notion"]) source!: "notion";
  @IsString() @MaxLength(100) notionPageId!: string;
  @IsString() @MaxLength(200) notionApiKey!: string;
}
