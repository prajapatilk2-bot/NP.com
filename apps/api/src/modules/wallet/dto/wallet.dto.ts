import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Type } from "class-transformer";
import { IsBoolean, IsDate, IsIn, IsInt, IsNotEmpty, IsObject, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from "class-validator";
import { WALLET_JOBS } from "../wallet-rewards.service";

const TYPES = ["CREDIT_TOPUP", "CREDIT_REFUND", "CREDIT_CASHBACK", "CREDIT_REFERRAL", "CREDIT_BIRTHDAY", "CREDIT_ADMIN", "DEBIT_ORDER", "DEBIT_EXPIRY", "DEBIT_ADMIN", "DEBIT_REVERSAL"] as const;

export class LedgerQueryDto {
  @ApiPropertyOptional({ enum: TYPES }) @IsOptional() @IsIn(TYPES) type?: (typeof TYPES)[number];
  @ApiPropertyOptional({ enum: ["CASH", "PROMO"] }) @IsOptional() @IsIn(["CASH", "PROMO"]) bucket?: "CASH" | "PROMO";
  @ApiPropertyOptional({ enum: ["CREDIT", "DEBIT"] }) @IsOptional() @IsIn(["CREDIT", "DEBIT"]) direction?: "CREDIT" | "DEBIT";
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() from?: Date;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() to?: Date;
  @ApiPropertyOptional({ default: 1 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(10_000) page?: number;
  @ApiPropertyOptional({ default: 20 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
}

export class AdminLedgerQueryDto extends LedgerQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(64) customerId?: string;
}

export class DashboardQueryDto {
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() from?: Date;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() to?: Date;
}

export class CreateTopupDto {
  @ApiProperty({ description: "Paise (₹500 = 50000); must be within Admin → Wallet → top-up limits" }) @Type(() => Number) @IsInt() @Min(100) @Max(100_000_000) amountPaise!: number;
}

export class VerifyTopupDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(64) topupId!: string;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(100) gatewayOrderId!: string;
  @ApiPropertyOptional({ description: "Razorpay payment id (Cashfree is checked server-side)" }) @IsOptional() @IsString() @MaxLength(100) gatewayPaymentId?: string;
  @ApiPropertyOptional({ description: "Razorpay checkout signature" }) @IsOptional() @IsString() @MaxLength(256) signature?: string;
}

export class TopupIdParamDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(64) topupId!: string;
}

export class UpdateWalletSettingsDto {
  @ApiPropertyOptional({ description: "Master switch (same as Payments & Delivery → NutroPact Cash)" }) @IsOptional() @IsBoolean() enabled?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsString() @IsNotEmpty() @MaxLength(60) label?: string;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @IsString() @MaxLength(200) description?: string | null;
  @ApiPropertyOptional({ description: "The full wallet settings object (validated)" }) @IsOptional() @IsObject() config?: Record<string, unknown>;
}

export class AdjustWalletDto {
  @ApiProperty({ enum: ["CREDIT", "DEBIT"] }) @IsIn(["CREDIT", "DEBIT"]) direction!: "CREDIT" | "DEBIT";
  @ApiProperty({ enum: ["CASH", "PROMO"] }) @IsIn(["CASH", "PROMO"]) bucket!: "CASH" | "PROMO";
  @ApiProperty({ description: "Paise" }) @Type(() => Number) @IsInt() @Min(1) @Max(100_000_000) amountPaise!: number;
  @ApiProperty({ description: "Mandatory, kept in the ledger and the audit log" }) @IsString() @MinLength(3) @MaxLength(500) reason!: string;
  @ApiPropertyOptional({ description: "Client-generated id so a double click is applied once" }) @IsOptional() @Matches(/^[A-Za-z0-9-]{8,64}$/) requestId?: string;
  @ApiPropertyOptional({ description: "PROMO credits: expiry (default: Admin → Wallet → promo expiry days)" }) @IsOptional() @Type(() => Date) @IsDate() expiresAt?: Date;
}

export class FreezeWalletDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(300) reason?: string;
}

export class WalletJobParamDto {
  @ApiProperty({ enum: WALLET_JOBS }) @IsIn([...WALLET_JOBS]) job!: (typeof WALLET_JOBS)[number];
}
