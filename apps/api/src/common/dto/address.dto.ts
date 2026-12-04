import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { IsNotEmpty, IsOptional, IsString, Matches, MaxLength } from "class-validator";

export const PHONE_REGEX = /^\+?[0-9]{10,15}$/;

export class AddressDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(100) firstName!: string;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(100) lastName!: string;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(200) addressLine1!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) addressLine2?: string;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(100) city!: string;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(100) state!: string;
  @ApiProperty() @IsString() @Matches(/^[A-Za-z0-9 -]{3,10}$/, { message: "pincode is invalid" }) pincode!: string;
  @ApiPropertyOptional({ default: "IN" }) @IsOptional() @IsString() @MaxLength(2) country?: string;
  @ApiProperty() @IsString() @Matches(PHONE_REGEX, { message: "phone must be 10-15 digits, optional leading +" }) phone!: string;
}
