import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Transform } from "class-transformer";
import { IsBoolean, IsEmail, ValidateIf, IsNotEmpty, IsOptional, IsString, Matches, MaxLength, MinLength } from "class-validator";
import { PHONE_REGEX } from "../../../common/dto/address.dto";

const lower = ({ value }: { value: unknown }) => (typeof value === "string" ? value.trim().toLowerCase() : value);
const trim = ({ value }: { value: unknown }) => (typeof value === "string" ? value.trim() : value);

/** bcrypt only uses the first 72 bytes, hence MaxLength(72). */
export const PASSWORD_RULES = {
  min: 8,
  max: 72,
  regex: /^(?=.*[A-Za-z])(?=.*\d).+$/,
  message: "password must contain at least one letter and one number",
};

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

  @ApiProperty({ minLength: 8 }) @IsString() @MinLength(PASSWORD_RULES.min) @MaxLength(PASSWORD_RULES.max) @Matches(PASSWORD_RULES.regex, { message: PASSWORD_RULES.message })
  password!: string;

  @ApiPropertyOptional({ default: false }) @IsOptional() @IsBoolean()
  marketingConsent?: boolean;

  @ApiPropertyOptional({ default: false, description: "Opt-in to WhatsApp messages; nothing may be sent without it" }) @IsOptional() @IsBoolean()
  whatsappConsent?: boolean;
}

export class LoginDto {
  @ApiPropertyOptional({ description: "Email OR phone is required" }) @IsOptional() @Transform(lower) @IsEmail()
  email?: string;

  @ApiPropertyOptional() @IsOptional() @Transform(trim) @Matches(PHONE_REGEX, { message: "phone must be 10-15 digits, optional leading +" })
  phone?: string;

  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(PASSWORD_RULES.max)
  password!: string;
}

export class AdminLoginDto {
  @ApiProperty() @Transform(lower) @IsEmail()
  email!: string;

  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(PASSWORD_RULES.max)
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

  @ApiProperty({ minLength: 8 }) @IsString() @MinLength(PASSWORD_RULES.min) @MaxLength(PASSWORD_RULES.max) @Matches(PASSWORD_RULES.regex, { message: PASSWORD_RULES.message })
  newPassword!: string;
}
