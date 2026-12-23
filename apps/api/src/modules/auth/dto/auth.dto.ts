import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Transform } from "class-transformer";
import { IsBoolean, IsEmail, IsIn, IsObject, ValidateIf, IsNotEmpty, IsOptional, IsString, Matches, MaxLength, MinLength } from "class-validator";
import { PHONE_REGEX } from "../../../common/dto/address.dto";

const lower = ({ value }: { value: unknown }) => (typeof value === "string" ? value.trim().toLowerCase() : value);
const trim = ({ value }: { value: unknown }) => (typeof value === "string" ? value.trim() : value);

import { CUSTOMER_PASSWORD, CUSTOMER_PASSWORD_MESSAGE, NotCommonPassword, PASSWORD_COMPLEXITY } from "../../../common/security/password-policy";
import { NoNullBytes } from "../../../common/security/no-null-bytes.decorator";

/** Customer password policy: 8–128 chars, upper + lower + digit + special, not a common password (pre-hashed if >72 bytes). */
export const PASSWORD_RULES = { min: CUSTOMER_PASSWORD.min, max: CUSTOMER_PASSWORD.max, regex: PASSWORD_COMPLEXITY, message: CUSTOMER_PASSWORD_MESSAGE };

export class RegisterDto {
  @ApiPropertyOptional({ example: "Aarav Sharma", description: "Full name. Alternatively send firstName (+ lastName)." })
  @ValidateIf((o: RegisterDto) => o.firstName === undefined) @Transform(trim) @IsString() @IsNotEmpty() @MaxLength(150)
  name?: string;

  @ApiPropertyOptional({ example: "Aarav" }) @IsOptional() @Transform(trim) @IsString() @IsNotEmpty() @MaxLength(100)
  firstName?: string;

  @ApiPropertyOptional({ example: "Sharma" }) @IsOptional() @Transform(trim) @IsString() @MaxLength(100)
  lastName?: string;

  @ApiProperty() @Transform(lower) @IsEmail() @MaxLength(254)
  email!: string;

  @ApiProperty({ example: "+919876543210" }) @Transform(trim) @Matches(PHONE_REGEX, { message: "phone must be 10-15 digits, optional leading +" })
  phone!: string;

  @ApiProperty({ minLength: 8 }) @IsString() @MinLength(PASSWORD_RULES.min, { message: PASSWORD_RULES.message }) @MaxLength(PASSWORD_RULES.max) @Matches(PASSWORD_RULES.regex, { message: PASSWORD_RULES.message }) @NotCommonPassword()
  password!: string;

  @ApiPropertyOptional({ default: false }) @IsOptional() @IsBoolean()
  marketingConsent?: boolean;

  @ApiPropertyOptional({ default: false, description: "Opt-in to WhatsApp messages; nothing may be sent without it" }) @IsOptional() @IsBoolean()
  whatsappConsent?: boolean;

  @ApiPropertyOptional({ description: "Answers to the admin-designed extra signup fields: { <fieldId>: value }. Unknown ids are dropped; required fields are enforced against the live form." })
  @IsOptional() @IsObject()
  customFields?: Record<string, unknown>;

  @ApiPropertyOptional({ description: "A friend's NutroPact Cash referral code (unknown codes are ignored)" }) @IsOptional() @Transform(trim) @Matches(/^[A-Za-z0-9]{4,20}$/, { message: "referralCode must be 4-20 letters or digits" })
  referralCode?: string;
}

export class VerifyEmailDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(256)
  token!: string;
}

export class VerifyPhoneDto {
  @ApiProperty() @Transform(lower) @IsEmail()
  email!: string;

  @ApiProperty({ example: "123456" }) @Transform(trim) @Matches(/^\d{6}$/, { message: "code must be 6 digits" })
  code!: string;
}

export class ResendVerificationDto {
  @ApiProperty() @Transform(lower) @IsEmail()
  email!: string;

  @ApiProperty({ enum: ["email", "phone"] }) @IsIn(["email", "phone"])
  channel!: "email" | "phone";
}

export class LoginDto {
  @ApiPropertyOptional({ description: "Email OR phone is required" }) @IsOptional() @Transform(lower) @IsEmail()
  email?: string;

  @ApiPropertyOptional() @IsOptional() @Transform(trim) @Matches(PHONE_REGEX, { message: "phone must be 10-15 digits, optional leading +" })
  phone?: string;

  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(PASSWORD_RULES.max) @NoNullBytes()
  password!: string;
}

export class AdminLoginDto {
  @ApiProperty() @Transform(lower) @IsEmail()
  email!: string;

  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(PASSWORD_RULES.max) @NoNullBytes()
  password!: string;
}

export class RefreshTokenDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(512)
  refreshToken!: string;
}

export class ForgotPasswordDto {
  @ApiProperty() @Transform(lower) @IsEmail()
  email!: string;
}

export class ResetPasswordDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(256)
  token!: string;

  @ApiProperty({ minLength: 8 }) @IsString() @MinLength(PASSWORD_RULES.min, { message: PASSWORD_RULES.message }) @MaxLength(PASSWORD_RULES.max) @Matches(PASSWORD_RULES.regex, { message: PASSWORD_RULES.message }) @NotCommonPassword()
  newPassword!: string;
}
