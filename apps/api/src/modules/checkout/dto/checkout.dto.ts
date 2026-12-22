import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Type } from "class-transformer";
import { ArrayMaxSize, IsArray, IsBoolean, IsEnum, IsIn, IsInt, IsISO8601, IsObject, IsOptional, IsString, Matches, Max, MaxLength, Min } from "class-validator";
import { PaymentMethodCode } from "@nutropact/database";
import { PAYMENT_GATEWAYS } from "../../../common/providers/provider-keys";

const PIN = /^\d{6}$/;
const ID = /^[A-Za-z0-9_-]{1,40}$/;

/** Money is integer paise; percentages inside `config` are basis points (100 bp = 1%). */
export class UpdatePaymentMethodDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(60) label?: string;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @IsString() @MaxLength(200) description?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @Matches(ID) iconMediaId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isEnabled?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isPrimary?: boolean;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(100_000_000) minOrderPaise?: number | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(100_000_000) maxOrderPaise?: number | null;
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @IsArray() @ArrayMaxSize(20000) @Matches(PIN, { each: true, message: "each pincode must be 6 digits" }) allowedPincodes?: string[];
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @IsArray() @ArrayMaxSize(20000) @Matches(PIN, { each: true, message: "each pincode must be 6 digits" }) blockedPincodes?: string[];
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @IsArray() @ArrayMaxSize(40) @IsString({ each: true }) @MaxLength(60, { each: true }) allowedStates?: string[];
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @IsArray() @ArrayMaxSize(40) @IsString({ each: true }) @MaxLength(60, { each: true }) blockedStates?: string[];
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @IsArray() @ArrayMaxSize(100) @Matches(ID, { each: true }) blockedSegmentIds?: string[];
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @IsArray() @ArrayMaxSize(500) @Matches(ID, { each: true }) excludedCategoryIds?: string[];
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @IsArray() @ArrayMaxSize(2000) @Matches(ID, { each: true }) excludedProductIds?: string[];
  @ApiPropertyOptional({ description: "Method settings (COD fee, partial-COD advance, prepaid discount). Validated per method." }) @IsOptional() @IsObject() config?: Record<string, unknown>;
}

export class ReorderPaymentMethodsDto {
  @ApiProperty({ enum: PaymentMethodCode, isArray: true }) @IsArray() @IsEnum(PaymentMethodCode, { each: true }) codes!: PaymentMethodCode[];
}

export class MethodCodeParamDto {
  @ApiProperty({ enum: PaymentMethodCode }) @IsEnum(PaymentMethodCode) code!: PaymentMethodCode;
}

export class DeliveryConfigDto {
  @ApiProperty({ description: "{ mode: FREE|FLAT|FREE_ABOVE|WEIGHT_SLABS, flatPaise, freeAbovePaise, weightSlabs: [{ upToGrams, chargePaise }], useZones, express: { enabled, extraPaise, etaText }, defaultEtaText }" })
  @IsObject() config!: Record<string, unknown>;
}

export class GatewaySelectionDto {
  @ApiProperty({ enum: PAYMENT_GATEWAYS }) @IsIn(PAYMENT_GATEWAYS as unknown as string[]) active!: string;
  @ApiProperty({ enum: [...PAYMENT_GATEWAYS, "none"] }) @IsIn([...PAYMENT_GATEWAYS, "none"]) fallback!: string;
}

export class GatewayParamDto {
  @ApiProperty({ enum: PAYMENT_GATEWAYS }) @IsIn(PAYMENT_GATEWAYS as unknown as string[]) id!: (typeof PAYMENT_GATEWAYS)[number];
}

export class PincodeParamDto {
  @ApiProperty({ example: "560001" }) @Matches(PIN, { message: "pincode must be 6 digits" }) pincode!: string;
}

export class PincodeQueryDto {
  @ApiPropertyOptional({ description: "Merchandise value in paise (after discounts) for the free-delivery threshold" }) @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(100_000_000) amountPaise?: number;
  @ApiPropertyOptional({ description: "Product being viewed (COD exclusions)" }) @IsOptional() @Matches(ID) productId?: string;
}

export class PaymentReportQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsISO8601() from?: string;
  @ApiPropertyOptional() @IsOptional() @IsISO8601() to?: string;
}
