import { ApiProperty } from "@nestjs/swagger";
import { Transform, Type } from "class-transformer";
import { IsInt, IsNotEmpty, IsString, IsUUID, Matches, Max, Min } from "class-validator";

export const MAX_LINE_QTY = 99;

export class AddCartItemDto {
  @ApiProperty() @IsString() @IsNotEmpty() variantId!: string;
  @ApiProperty({ minimum: 1, maximum: MAX_LINE_QTY }) @Type(() => Number) @IsInt() @Min(1) @Max(MAX_LINE_QTY) quantity!: number;
}

export class AddCartBundleDto {
  @ApiProperty() @IsString() @IsNotEmpty() bundleId!: string;
  @ApiProperty({ minimum: 1, maximum: MAX_LINE_QTY }) @Type(() => Number) @IsInt() @Min(1) @Max(MAX_LINE_QTY) quantity!: number;
}

export class UpdateCartItemDto {
  @ApiProperty({ minimum: 1, maximum: MAX_LINE_QTY, description: "Use DELETE to remove a line" }) @Type(() => Number) @IsInt() @Min(1) @Max(MAX_LINE_QTY) quantity!: number;
}

export class ApplyCouponDto {
  @ApiProperty() @Transform(({ value }) => (typeof value === "string" ? value.trim().toUpperCase() : value)) @Matches(/^[A-Z0-9_-]{3,32}$/, { message: "code is invalid" }) code!: string;
}

export class MergeCartDto {
  @ApiProperty({ description: "The X-Guest-Token of the guest cart to merge" }) @IsUUID() guestToken!: string;
}

export class CartItemParamDto {
  @ApiProperty() @IsString() @IsNotEmpty() itemId!: string;
}
