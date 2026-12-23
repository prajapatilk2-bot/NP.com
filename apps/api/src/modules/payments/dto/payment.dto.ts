import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Transform, Type } from "class-transformer";
import { IsEmail, IsIn, IsInt, IsNotEmpty, IsNumber, IsOptional, IsString, Max, MaxLength, Min } from "class-validator";
import { PAYMENT_GATEWAYS } from "../../../common/providers/provider-keys";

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
  @ApiPropertyOptional({ enum: ["ORIGINAL", "WALLET"], default: "ORIGINAL", description: "WALLET: credit the customer's NutroPact Cash instead of refunding through the gateway" })
  @IsOptional() @IsIn(["ORIGINAL", "WALLET"]) destination?: "ORIGINAL" | "WALLET";
}

/** Give back wallet-paid money on an order. Omit amountPaise to return all that is left. */
export class WalletReturnDto {
  @ApiPropertyOptional({ description: "Paise; default: everything still returnable" }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100_000_000) amountPaise?: number;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(500) reason!: string;
}

export class OrderIdParamDto {
  @ApiProperty() @IsString() @IsNotEmpty() orderId!: string;
}

export class VerifyGatewayPaymentDto {
  @ApiProperty() @IsString() @IsNotEmpty() orderId!: string;
  @ApiProperty({ description: "The gatewayOrderId returned by create-order" }) @IsString() @IsNotEmpty() @MaxLength(100) gatewayOrderId!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) gatewayPaymentId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(256) signature?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(40) timestamp?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(20) orderAmount?: string;
}

export class TestGatewayDto {
  @ApiPropertyOptional({ enum: PAYMENT_GATEWAYS, description: "Defaults to the active gateway" }) @IsOptional() @IsIn([...PAYMENT_GATEWAYS]) gateway?: (typeof PAYMENT_GATEWAYS)[number];
}

export class VerifyTokenDto {
  @ApiProperty({ description: "Gateway order id returned by POST /orders/create-token-order" }) @IsString() @IsNotEmpty() @MaxLength(100) tokenOrderId!: string;
  @ApiPropertyOptional({ description: "Razorpay only: payment id from the checkout handler" }) @IsOptional() @IsString() @MaxLength(100) tokenPaymentId?: string;
  @ApiPropertyOptional({ description: "Razorpay only: checkout signature" }) @IsOptional() @IsString() @MaxLength(256) tokenSignature?: string;
}
