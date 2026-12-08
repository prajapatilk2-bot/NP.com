import { IsBoolean, IsInt, IsOptional, IsString, Min } from "class-validator";
import { Type } from "class-transformer";

export class UpdateBirthdayConfigDto {
  @IsOptional() @IsBoolean() enabled?: boolean;
  @IsOptional() @IsInt() @Min(1) @Type(() => Number) daysBeforeBirthday?: number;
  @IsOptional() @IsInt() @Min(1) @Type(() => Number) reminderHours?: number;
  @IsOptional() @IsInt() @Min(1) @Type(() => Number) skipAfterHours?: number;
  @IsOptional() @IsString() messageTemplate?: string;
  @IsOptional() bundleItems?: Array<{ productId: string; quantity: number }>;
}

export class ConfirmGiftDto {
  @IsString() token!: string;
  address!: {
    firstName: string;
    lastName: string;
    addressLine1: string;
    addressLine2?: string;
    city: string;
    state: string;
    pincode: string;
    phone: string;
  };
}
