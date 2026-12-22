import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Type } from "class-transformer";
import { ArrayMaxSize, IsArray, IsBoolean, IsEnum, IsInt, IsNotEmpty, IsNumber, IsObject, IsOptional, IsString, Matches, Max, MaxLength, Min, ValidateNested } from "class-validator";
import { ShipmentStatus, ShippingProviderType, ShippingZoneType } from "@nutropact/database";
import { PaginationDto } from "../../../common/dto/pagination.dto";

const PIN = /^\d{6}$/;

export class CreateProviderDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(80) name!: string;
  @ApiProperty({ enum: ShippingProviderType }) @IsEnum(ShippingProviderType) type!: ShippingProviderType;
  @ApiPropertyOptional({ description: "Lower number = tried first" }) @IsOptional() @Type(() => Number) @IsInt() @Min(0) priority?: number;
}
export class UpdateProviderDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @IsNotEmpty() @MaxLength(80) name?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(0) priority?: number;
}
export class ConfigureProviderDto {
  @ApiProperty({ description: "Write-only credential fields for this provider type; blank = unchanged", example: { email: "ops@example.com" } })
  @IsObject() fields!: Record<string, string>;
}

export class CreatePackagingDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(80) name!: string;
  @ApiProperty() @Type(() => Number) @IsNumber() @Min(0.1) lengthCm!: number;
  @ApiProperty() @Type(() => Number) @IsNumber() @Min(0.1) widthCm!: number;
  @ApiProperty() @Type(() => Number) @IsNumber() @Min(0.1) heightCm!: number;
  @ApiProperty() @Type(() => Number) @IsNumber() @Min(0) weightGrams!: number;
  @ApiProperty() @Type(() => Number) @IsNumber() @Min(1) maxWeightGrams!: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(0) stock?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(0) reorderLevel?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(0) costPrice?: number;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
}
export class UpdatePackagingDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @IsNotEmpty() @MaxLength(80) name?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(0.1) lengthCm?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(0.1) widthCm?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(0.1) heightCm?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(0) weightGrams?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(1) maxWeightGrams?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(0) reorderLevel?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(0) costPrice?: number;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
}
export class StockAdjustDto {
  @ApiProperty({ example: 10, description: "+10 adds, -5 removes" }) @Type(() => Number) @IsInt() adjustment!: number;
}
export class SuggestBoxItemDto {
  @ApiProperty() @IsString() @IsNotEmpty() productId!: string;
  @ApiProperty() @Type(() => Number) @IsInt() @Min(1) quantity!: number;
}
export class SuggestBoxDto {
  @ApiProperty({ type: [SuggestBoxItemDto] }) @IsArray() @ValidateNested({ each: true }) @Type(() => SuggestBoxItemDto) items!: SuggestBoxItemDto[];
}

/** Money is integer paise. A zone matches by explicit pincodes, a pincode range, or whole states (at least one is required). */
export class CreateZoneDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(80) name!: string;
  @ApiProperty({ enum: ShippingZoneType }) @IsEnum(ShippingZoneType) zoneType!: ShippingZoneType;
  @ApiPropertyOptional({ example: "110001" }) @IsOptional() @Matches(PIN, { message: "pincodeFrom must be 6 digits" }) pincodeFrom?: string;
  @ApiPropertyOptional({ example: "110999" }) @IsOptional() @Matches(PIN, { message: "pincodeTo must be 6 digits" }) pincodeTo?: string;
  @ApiProperty() @Type(() => Number) @IsInt() @Min(1) maxDeliveryDays!: number;
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @IsArray() @ArrayMaxSize(20000) @Matches(PIN, { each: true, message: "each pincode must be 6 digits" }) pincodes?: string[];
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @IsArray() @ArrayMaxSize(40) @IsString({ each: true }) @MaxLength(60, { each: true }) states?: string[];
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(1000) priority?: number;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(10_000_000) standardChargePaise?: number | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(10_000_000) expressChargePaise?: number | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(100_000_000) freeAbovePaise?: number | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(80) etaText?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(80) expressEtaText?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() codAvailable?: boolean;
}
export class UpdateZoneDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @IsNotEmpty() @MaxLength(80) name?: string;
  @ApiPropertyOptional({ enum: ShippingZoneType }) @IsOptional() @IsEnum(ShippingZoneType) zoneType?: ShippingZoneType;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @Matches(PIN) pincodeFrom?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @Matches(PIN) pincodeTo?: string | null;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) maxDeliveryDays?: number;
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @IsArray() @ArrayMaxSize(20000) @Matches(PIN, { each: true, message: "each pincode must be 6 digits" }) pincodes?: string[];
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @IsArray() @ArrayMaxSize(40) @IsString({ each: true }) @MaxLength(60, { each: true }) states?: string[];
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(1000) priority?: number;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(10_000_000) standardChargePaise?: number | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(10_000_000) expressChargePaise?: number | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(100_000_000) freeAbovePaise?: number | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(80) etaText?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(80) expressEtaText?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() codAvailable?: boolean;
}
export class ImportZonesDto {
  @ApiProperty({ description: "CSV text: name,zone_type,pincodes,states,standard_charge,express_charge,free_above,eta,express_eta,cod,max_delivery_days,priority (rupees; pincodes/states separated by ; or spaces; ranges like 110001-110099 allowed)" })
  @IsString() @MaxLength(2_000_000) csv!: string;
  @ApiPropertyOptional({ description: "true = validate and report only, write nothing" }) @IsOptional() @IsBoolean() dryRun?: boolean;
}
export class ZoneLookupDto {
  @ApiProperty() @Matches(PIN, { message: "pincode must be 6 digits" }) pincode!: string;
}

export class ShipmentQueryDto extends PaginationDto {
  @ApiPropertyOptional({ enum: ShipmentStatus }) @IsOptional() @IsEnum(ShipmentStatus) status?: ShipmentStatus;
}
export class OverrideCourierDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(80) courierCode!: string;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(80) courierName!: string;
  @ApiPropertyOptional({ description: "Provider that owns this courier code (defaults to the shipment's provider)" }) @IsOptional() @IsString() providerId?: string;
}
export class NdrQueryDto {
  @ApiPropertyOptional({ enum: ["OPEN", "REATTEMPT_REQUESTED", "RESOLVED", "RTO"] }) @IsOptional() @IsEnum(["OPEN", "REATTEMPT_REQUESTED", "RESOLVED", "RTO"]) status?: "OPEN" | "REATTEMPT_REQUESTED" | "RESOLVED" | "RTO";
}
export class ShipmentIdParamDto { @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(64) shipmentId!: string; }
export class OrderIdParamDto { @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(64) orderId!: string; }
export class ProviderIdParamDto { @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(64) providerId!: string; }

export class ShippingSettingsDto {
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) default_sla_days?: number;
  @ApiPropertyOptional() @IsOptional() @Matches(/^(\d{6})?$/, { message: "pickup_pincode must be 6 digits" }) pickup_pincode?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(20) staff_whatsapp?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() partial_cod_enabled?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsEnum(["fixed", "percentage"]) partial_cod_type?: "fixed" | "percentage";
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(1) partial_cod_fixed_amount?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(1) partial_cod_percentage?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(120) partial_cod_label?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() cod_enabled?: boolean;
}

export class PartialCodConfigQueryDto {
  @ApiPropertyOptional({ description: "Cart total in INR (needed for percentage mode)" }) @IsOptional() @Type(() => Number) @IsNumber() @Min(0) amount?: number;
}
