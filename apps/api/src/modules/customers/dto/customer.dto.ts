import { NotCommonPassword } from "../../../common/security/password-policy";
import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Transform, Type } from "class-transformer";
import { IsBoolean, IsDate, IsIn, IsNotEmpty, IsOptional, IsString, Matches, MaxLength, MinLength } from "class-validator";
import { AddressDto, PHONE_REGEX } from "../../../common/dto/address.dto";
import { PaginationDto } from "../../../common/dto/pagination.dto";
import { PASSWORD_RULES } from "../../auth/dto/auth.dto";

export class UpdateProfileDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @IsNotEmpty() @MaxLength(100) firstName?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) lastName?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(PHONE_REGEX, { message: "phone must be 10-15 digits, optional leading +" }) phone?: string;
}

export class ChangePasswordDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(PASSWORD_RULES.max) currentPassword!: string;
  @ApiProperty({ minLength: 8 }) @IsString() @MinLength(PASSWORD_RULES.min, { message: PASSWORD_RULES.message }) @MaxLength(PASSWORD_RULES.max) @Matches(PASSWORD_RULES.regex, { message: PASSWORD_RULES.message }) @NotCommonPassword() newPassword!: string;
}

export class CreateAddressDto extends AddressDto {
  @ApiPropertyOptional({ example: "Home" }) @IsOptional() @IsString() @MaxLength(50) label?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isDefault?: boolean;
}

export class UpdateAddressDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @IsNotEmpty() @MaxLength(100) firstName?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @IsNotEmpty() @MaxLength(100) lastName?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @IsNotEmpty() @MaxLength(200) addressLine1?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) addressLine2?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @IsNotEmpty() @MaxLength(100) city?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @IsNotEmpty() @MaxLength(100) state?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(/^[A-Za-z0-9 -]{3,10}$/, { message: "pincode is invalid" }) pincode?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2) country?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(PHONE_REGEX, { message: "phone must be 10-15 digits, optional leading +" }) phone?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(50) label?: string;
}

export class AddWishlistDto {
  @ApiProperty() @IsString() @IsNotEmpty() productId!: string;
}

export class ProductIdParamDto {
  @ApiProperty() @IsString() @IsNotEmpty() productId!: string;
}

export class AdminCustomerQueryDto extends PaginationDto {
  @ApiPropertyOptional({ description: "Name, email or phone" }) @IsOptional() @IsString() @MaxLength(100) search?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() createdFrom?: Date;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() createdTo?: Date;
  @ApiPropertyOptional({ enum: ["Champions", "Loyal", "New", "Needs Attention", "At Risk", "Hibernating"] }) @IsOptional() @IsIn(["Champions", "Loyal", "New", "Needs Attention", "At Risk", "Hibernating"]) rfmSegment?: string;
}
