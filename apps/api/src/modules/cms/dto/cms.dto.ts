import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Transform, Type } from "class-transformer";
import { ArrayMaxSize, IsArray, IsBoolean, IsDate, IsIn, IsInt, IsNotEmpty, IsObject, IsOptional, IsString, IsUrl, Matches, MaxLength, Min } from "class-validator";
import { PaginationDto } from "../../../common/dto/pagination.dto";

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
// Banner / menu links may be site-relative ("/products") or absolute.
const LINK = /^(\/[^\s]*|https?:\/\/[^\s]+)$/;

export class CreatePageDto {
  @ApiProperty() @Matches(SLUG, { message: "slug must be lowercase letters, numbers and hyphens" }) @MaxLength(120) slug!: string;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(200) title!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) metaTitle?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(400) metaDescription?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isPublished?: boolean;
  @ApiPropertyOptional({ description: "Ordered list of section configs, e.g. [{ type: 'hero', ... }]", type: [Object] })
  @IsOptional() @IsArray() @ArrayMaxSize(100) @IsObject({ each: true }) sections?: Record<string, unknown>[];
}

export class UpdatePageDto {
  @ApiPropertyOptional() @IsOptional() @Matches(SLUG, { message: "slug must be lowercase letters, numbers and hyphens" }) @MaxLength(120) slug?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @IsNotEmpty() @MaxLength(200) title?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) metaTitle?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(400) metaDescription?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isPublished?: boolean;
  @ApiPropertyOptional({ type: [Object] }) @IsOptional() @IsArray() @ArrayMaxSize(100) @IsObject({ each: true }) sections?: Record<string, unknown>[];
}

export class CreateBannerDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(150) name!: string;
  @ApiProperty() @IsUrl({ require_protocol: true, protocols: ["http", "https"] }) @MaxLength(2048) imageUrl!: string;
  @ApiPropertyOptional() @IsOptional() @IsUrl({ require_protocol: true, protocols: ["http", "https"] }) @MaxLength(2048) mobileImageUrl?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(40) imageMediaId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(40) mobileImageMediaId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsUrl({ require_protocol: true, protocols: ["http", "https"] }) @MaxLength(2048) tabletImageUrl?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(40) tabletImageMediaId?: string | null;
  @ApiPropertyOptional() @IsOptional() @Matches(LINK, { message: "linkUrl must be a /relative path or http(s) URL" }) @MaxLength(2048) linkUrl?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) altText?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(0) sortOrder?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() startsAt?: Date;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() endsAt?: Date;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(40) targetSegmentId?: string | null;
}

export class UpdateBannerDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @IsNotEmpty() @MaxLength(150) name?: string;
  @ApiPropertyOptional() @IsOptional() @IsUrl({ require_protocol: true, protocols: ["http", "https"] }) @MaxLength(2048) imageUrl?: string;
  @ApiPropertyOptional() @IsOptional() @IsUrl({ require_protocol: true, protocols: ["http", "https"] }) @MaxLength(2048) mobileImageUrl?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(40) imageMediaId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(40) mobileImageMediaId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsUrl({ require_protocol: true, protocols: ["http", "https"] }) @MaxLength(2048) tabletImageUrl?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(40) tabletImageMediaId?: string | null;
  @ApiPropertyOptional() @IsOptional() @Matches(LINK, { message: "linkUrl must be a /relative path or http(s) URL" }) @MaxLength(2048) linkUrl?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) altText?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(0) sortOrder?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() startsAt?: Date;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() endsAt?: Date;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(40) targetSegmentId?: string | null;
}

export const MENU_LOCATIONS = ["header", "footer", "mobile"] as const;
export type MenuLocation = (typeof MENU_LOCATIONS)[number];

export class MenuLocationParamDto {
  @ApiProperty({ enum: MENU_LOCATIONS }) @IsIn(MENU_LOCATIONS as unknown as string[]) location!: MenuLocation;
}

export class UpdateMenuDto {
  @ApiProperty({ description: "Menu tree JSON: [{ label, href, children?: [...] }]", type: [Object] }) @IsArray() @ArrayMaxSize(100) @IsObject({ each: true }) items!: Record<string, unknown>[];
  @ApiPropertyOptional({ description: "Menu settings object (announcement bar, CTA, footer social/contact/bottom bar, mobile banner/quick links). Replaces the stored config when sent." }) @IsOptional() @IsObject() config?: Record<string, unknown>;
  @ApiPropertyOptional() @IsOptional() @IsString() @IsNotEmpty() @MaxLength(100) name?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
}

export class SlugParamCmsDto {
  @ApiProperty() @Matches(SLUG, { message: "slug is invalid" }) @MaxLength(120) slug!: string;
}

export class CmsListQueryDto extends PaginationDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) search?: string;
}
