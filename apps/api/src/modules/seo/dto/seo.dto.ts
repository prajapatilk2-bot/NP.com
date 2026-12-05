import { Type } from "class-transformer";
import { ArrayMaxSize, IsArray, IsOptional, IsString, MaxLength, ValidateNested } from "class-validator";

export class FaqItemDto {
  @IsString() @MaxLength(300) question!: string;
  @IsString() @MaxLength(2000) answer!: string;
}

class BaseSeoDto {
  @IsOptional() @IsString() @MaxLength(120) metaTitle?: string;
  @IsOptional() @IsString() @MaxLength(320) metaDescription?: string;
  @IsOptional() @IsString() @MaxLength(500) ogImage?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(30) @ValidateNested({ each: true }) @Type(() => FaqItemDto) faqItems?: FaqItemDto[];
}

export class ProductSeoDto extends BaseSeoDto {
  @IsOptional() @IsString() @MaxLength(300) metaKeywords?: string;
  @IsOptional() @IsString() @MaxLength(500) canonicalUrl?: string;
}

export class CategorySeoDto extends BaseSeoDto {}
