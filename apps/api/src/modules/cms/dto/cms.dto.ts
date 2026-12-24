import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Transform, Type } from "class-transformer";
import { ArrayMaxSize, IsArray, IsBoolean, IsDate, IsEmail, IsIn, IsInt, IsNotEmpty, IsObject, IsOptional, IsString, IsUrl, Matches, MaxLength, Min } from "class-validator";
import { PaginationDto } from "../../../common/dto/pagination.dto";
import { type LinkTarget } from "@nutropact/blocks";

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
// Slugs reserved for system routes — a page may not take one of these.
export const RESERVED_PAGE_SLUGS = [
  "admin", "api", "shop", "cart", "checkout", "account", "p", "preview", "faqs", "login",
  "register", "forgot-password", "reset-password", "verify-email", "verify-phone", "track-order",
  "search", "products", "categories", "blog", "sitemap", "robots", "security-policy",
];
// Banner / menu links may be site-relative ("/products") or absolute.
const LINK = /^(\/[^\s]*|https?:\/\/[^\s]+)$/;

const PAGE_LAYOUTS = ["contained", "full-width"] as const;
const PAGE_STATUSES = ["DRAFT", "PUBLISHED", "SCHEDULED", "ARCHIVED"] as const;

export class CreatePageDto {
  @ApiProperty() @Matches(SLUG, { message: "slug must be lowercase letters, numbers and hyphens" }) @MaxLength(120) slug!: string;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(200) title!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(50) @IsIn(PAGE_STATUSES) status?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() publishAt?: Date;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isPublished?: boolean;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() publishedAt?: Date;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) metaTitle?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(400) metaDescription?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) seoTitle?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(400) seoDescription?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(40) ogImageMediaId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() noindex?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() showHeader?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() showFooter?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isHomepage?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(20) @IsIn(PAGE_LAYOUTS) layout?: string;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) version?: number;
  @ApiPropertyOptional({ description: "Ordered list of blocks (validated against BlockSchema)", type: [Object] })
  @IsOptional() @IsArray() @ArrayMaxSize(200) @IsObject({ each: true }) blocks?: Record<string, unknown>[];
  @ApiPropertyOptional({ description: "Legacy sections JSON (kept for back-compat, not deleted in this PR)", type: [Object] })
  @IsOptional() @IsArray() @ArrayMaxSize(200) @IsObject({ each: true }) sections?: Record<string, unknown>[];
}

export class UpdatePageDto {
  @ApiPropertyOptional() @IsOptional() @Matches(SLUG, { message: "slug must be lowercase letters, numbers and hyphens" }) @MaxLength(120) slug?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @IsNotEmpty() @MaxLength(200) title?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(50) @IsIn(PAGE_STATUSES) status?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() publishAt?: Date;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isPublished?: boolean;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() publishedAt?: Date;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) metaTitle?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(400) metaDescription?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) seoTitle?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(400) seoDescription?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(40) ogImageMediaId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() noindex?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() showHeader?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() showFooter?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isHomepage?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(20) @IsIn(PAGE_LAYOUTS) layout?: string;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) version?: number;
  @ApiPropertyOptional({ type: [Object] }) @IsOptional() @IsArray() @ArrayMaxSize(200) @IsObject({ each: true }) blocks?: Record<string, unknown>[];
  @ApiPropertyOptional({ type: [Object] }) @IsOptional() @IsArray() @ArrayMaxSize(200) @IsObject({ each: true }) sections?: Record<string, unknown>[];
}

export class PageRevisionDto {
  @ApiProperty() id!: string;
  @ApiProperty() pageId!: string;
  @ApiPropertyOptional() @IsObject() blocks?: Record<string, unknown>[];
  @ApiPropertyOptional() createdBy?: string | null;
  @ApiPropertyOptional() @Type(() => Date) @IsDate() createdAt?: Date;
}

export class CreatePageTemplateDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(200) name!: string;
  @ApiPropertyOptional({ type: [Object] }) @IsOptional() @IsArray() @ArrayMaxSize(200) @IsObject({ each: true }) blocks?: Record<string, unknown>[];
}

export class UpdatePageTemplateDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @IsNotEmpty() @MaxLength(200) name?: string;
  @ApiPropertyOptional({ type: [Object] }) @IsOptional() @IsArray() @ArrayMaxSize(200) @IsObject({ each: true }) blocks?: Record<string, unknown>[];
}

export class CreateBannerDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(150) name!: string;
  @ApiProperty() @IsUrl({ require_protocol: true, protocols: ["http", "https"] }) @MaxLength(2048) imageUrl!: string;
  @ApiPropertyOptional() @IsOptional() @IsUrl({ require_protocol: true, protocols: ["http", "https"] }) @MaxLength(2048) mobileImageUrl?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(40) imageMediaId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(40) mobileImageMediaId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsUrl({ require_protocol: true, protocols: ["http", "https"] }) @MaxLength(2048) tabletImageUrl?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(40) tabletImageMediaId?: string | null;
  @ApiPropertyOptional({ description: "Link URL: plain string, or a LinkTarget object ({type:'page',pageId:...})" }) @IsOptional() linkUrl?: string | LinkTarget;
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
  @ApiPropertyOptional({ description: "Link URL: plain string, or a LinkTarget object ({type:'page',pageId:...})" }) @IsOptional() linkUrl?: string | LinkTarget;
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

/** Single menu item with a typed link target. Replaces free-text href strings. */
export class MenuItemInput {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(100) label!: string;
  @ApiProperty() @IsObject() @IsNotEmpty() href!: LinkTarget;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) icon?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(50) badge?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() enabled?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() newTab?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) sortOrder?: number;
  @ApiPropertyOptional({ type: [Object] }) @IsOptional() @IsArray() @ArrayMaxSize(50) @IsObject({ each: true }) children?: MenuItemInput[];
}

export class SlugParamCmsDto {
  @ApiProperty() @Matches(SLUG, { message: "slug is invalid" }) @MaxLength(120) slug!: string;
}

export class CmsListQueryDto extends PaginationDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) search?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @IsIn(PAGE_STATUSES) status?: string;
}

export class ContactMessageDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(200) name!: string;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(320) @IsEmail() email!: string;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(5000) message!: string;
  // Honeypot: legitimate users leave it empty; bots tend to fill every field. Reject if present.
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) website?: string;
}

export class ContactMessageResponseDto {
  @ApiProperty() id!: string;
  @ApiProperty() name!: string;
  @ApiProperty() email!: string;
  @ApiProperty() message!: string;
  @ApiPropertyOptional() @IsBoolean() isRead?: boolean;
  @ApiPropertyOptional() @Type(() => Date) @IsDate() createdAt?: Date;
}

export class ContactMessageListQueryDto extends PaginationDto {
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isRead?: boolean;
}
