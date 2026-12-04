import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Transform, Type } from "class-transformer";
import { IsEmail, IsNotEmpty, IsNumber, IsOptional, IsString, MaxLength, Min } from "class-validator";

export class CreatePaymentOrderDto {
  @ApiProperty() @IsString() @IsNotEmpty() orderId!: string;
  @ApiPropertyOptional({ description: "Guest orders only: the email used at checkout (proves ownership)" }) @IsOptional() @Transform(({ value }) => (typeof value === "string" ? value.trim().toLowerCase() : value)) @IsEmail() email?: string;
}

export class VerifyPaymentDto {
  @ApiProperty() @IsString() @IsNotEmpty() orderId!: string;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(100) razorpayOrderId!: string;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(100) razorpayPaymentId!: string;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(256) razorpaySignature!: string;
}

export class RefundDto {
  @ApiProperty({ description: "Rupees; cannot exceed the un-refunded captured amount" }) @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(1) amount!: number;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(500) reason!: string;
}

export class OrderIdParamDto {
  @ApiProperty() @IsString() @IsNotEmpty() orderId!: string;
}
