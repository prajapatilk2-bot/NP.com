import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Transform, Type } from "class-transformer";
import { IsBoolean, IsDate, IsEmail, IsEnum, IsIn, IsInt, IsNotEmpty, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min, ValidateNested } from "class-validator";
import { FulfillmentStatus, OrderStatus, PaymentStatus } from "@nutropact/database";
import { AddressDto, PHONE_REGEX } from "../../../common/dto/address.dto";
import { PaginationDto } from "../../../common/dto/pagination.dto";

const lower = ({ value }: { value: unknown }) => (typeof value === "string" ? value.trim().toLowerCase() : value);

export class UtmDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) source?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) medium?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(150) campaign?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(150) content?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(150) term?: string;
}

export class CreateOrderDto {
  @ApiPropertyOptional({ type: UtmDto, description: "UTM params captured from the landing URL (never inferred)" }) @IsOptional() @ValidateNested() @Type(() => UtmDto) utm?: UtmDto;

  @ApiPropertyOptional({ description: "Defaults to the caller's own cart (customer JWT or X-Guest-Token)" }) @IsOptional() @IsString() @IsNotEmpty() cartId?: string;

  @ApiPropertyOptional({ description: "Saved address id (logged-in customers). Provide this OR shippingAddress." }) @IsOptional() @IsString() shippingAddressId?: string;
  @ApiPropertyOptional({ type: AddressDto }) @IsOptional() @ValidateNested() @Type(() => AddressDto) shippingAddress?: AddressDto;
  @ApiPropertyOptional({ description: "Defaults to the shipping address when both billing fields are omitted" }) @IsOptional() @IsString() billingAddressId?: string;
  @ApiPropertyOptional({ type: AddressDto }) @IsOptional() @ValidateNested() @Type(() => AddressDto) billingAddress?: AddressDto;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) notes?: string;
  @ApiPropertyOptional({ enum: ["PREPAID", "COD", "PARTIAL_COD", "WALLET"], default: "PREPAID", description: "PARTIAL_COD requires the token* fields (token paid via POST /payments/create-token-order). WALLET: NutroPact Cash pays the whole order (no gateway)" })
  @IsOptional() @IsIn(["PREPAID", "COD", "PARTIAL_COD", "WALLET"]) paymentMethod?: "PREPAID" | "COD" | "PARTIAL_COD" | "WALLET";
  @ApiPropertyOptional({ description: "Use NutroPact Cash (logged-in customers). Priced server-side: promo first, each balance within its per-order cap" }) @IsOptional() @IsBoolean() useWallet?: boolean;
  @ApiPropertyOptional({ description: "Use at most this much NutroPact Cash (paise); default: as much as allowed" }) @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(100_000_000) walletMaxPaise?: number;

  @ApiPropertyOptional({ enum: ["STANDARD", "EXPRESS"], default: "STANDARD" }) @IsOptional() @IsIn(["STANDARD", "EXPRESS"]) deliverySpeed?: "STANDARD" | "EXPRESS";
  @ApiPropertyOptional({ description: "PARTIAL_COD: token amount paid (INR) — must equal the server-computed token" }) @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(1) tokenAmount?: number;
  @ApiPropertyOptional({ description: "PARTIAL_COD: gateway payment id of the token payment (Razorpay only; other gateways are verified server-side)" }) @IsOptional() @IsString() @MaxLength(100) tokenPaymentId?: string;
  @ApiPropertyOptional({ description: "PARTIAL_COD: gateway order id from create-token-order" }) @IsOptional() @IsString() @MaxLength(100) tokenOrderId?: string;
  @ApiPropertyOptional({ description: "PARTIAL_COD: Razorpay checkout signature (Razorpay only) (verified server-side before the order is accepted)" }) @IsOptional() @IsString() @MaxLength(256) tokenSignature?: string;

  @ApiPropertyOptional({ description: "Required for guest checkout" }) @IsOptional() @Transform(lower) @IsEmail() guestEmail?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(PHONE_REGEX, { message: "guestPhone must be 10-15 digits, optional leading +" }) guestPhone?: string;
}

export class TrackOrderQueryDto {
  @ApiProperty() @Transform(lower) @IsEmail() email!: string;
  @ApiProperty({ example: "NP-20261204-00001" }) @IsString() @Matches(/^NP-\d{8}-\d{5,}$/, { message: "orderNumber format is NP-YYYYMMDD-XXXXX" }) orderNumber!: string;
}

export class OrderNumberParamDto {
  @ApiProperty() @IsString() @Matches(/^NP-\d{8}-\d{5,}$/, { message: "orderNumber format is NP-YYYYMMDD-XXXXX" }) orderNumber!: string;
}

export class AdminOrderQueryDto extends PaginationDto {
  @ApiPropertyOptional({ enum: OrderStatus }) @IsOptional() @IsEnum(OrderStatus) status?: OrderStatus;
  @ApiPropertyOptional({ enum: PaymentStatus }) @IsOptional() @IsEnum(PaymentStatus) paymentStatus?: PaymentStatus;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() dateFrom?: Date;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() dateTo?: Date;
  @ApiPropertyOptional({ description: "Order number, email or phone" }) @IsOptional() @IsString() @MaxLength(100) search?: string;
}

export class UpdateOrderStatusDto {
  @ApiProperty({ enum: OrderStatus }) @IsEnum(OrderStatus) status!: OrderStatus;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) note?: string;
}

export class UpdateFulfillmentDto {
  @ApiProperty({ enum: FulfillmentStatus }) @IsEnum(FulfillmentStatus) fulfillmentStatus!: FulfillmentStatus;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) trackingNumber?: string;
}

export class AddOrderNoteDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(2000) note!: string;
}

export class CreateTokenOrderDto {
  @ApiProperty({ description: "Client-generated pending-order reference (the order does not exist until the token is paid)" }) @IsString() @IsNotEmpty() @MaxLength(64) orderId!: string;
  @ApiProperty({ description: "Token amount in INR — must equal the server-computed token for the current cart" }) @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(1) amount!: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @IsNotEmpty() cartId?: string;
  @ApiPropertyOptional({ description: "Guest checkout: name/email/phone passed to the gateway (logged-in customers use their account)" }) @IsOptional() @IsString() @MaxLength(100) name?: string;
  @ApiPropertyOptional() @IsOptional() @IsEmail() @MaxLength(200) email?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(20) phone?: string;
  @ApiPropertyOptional({ description: "Delivery address (saved id or inline) so the advance is priced exactly like the order (zone charges, COD rules)" }) @IsOptional() @IsString() @MaxLength(40) shippingAddressId?: string;
  @ApiPropertyOptional({ type: AddressDto }) @IsOptional() @ValidateNested() @Type(() => AddressDto) shippingAddress?: AddressDto;
  @ApiPropertyOptional({ enum: ["STANDARD", "EXPRESS"] }) @IsOptional() @IsIn(["STANDARD", "EXPRESS"]) deliverySpeed?: "STANDARD" | "EXPRESS";
  @ApiPropertyOptional({ description: "Use NutroPact Cash (logged-in customers). Priced server-side: promo first, each balance within its per-order cap" }) @IsOptional() @IsBoolean() useWallet?: boolean;
  @ApiPropertyOptional({ description: "Use at most this much NutroPact Cash (paise); default: as much as allowed" }) @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(100_000_000) walletMaxPaise?: number;
}

/** Checkout quote: totals for every payment method. Address is optional (pincode alone is enough for delivery + COD rules). */
export class CheckoutQuoteDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @IsNotEmpty() cartId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(40) shippingAddressId?: string;
  @ApiPropertyOptional({ type: AddressDto }) @IsOptional() @ValidateNested() @Type(() => AddressDto) shippingAddress?: AddressDto;
  @ApiPropertyOptional({ example: "560001" }) @IsOptional() @Matches(/^\d{6}$/, { message: "pincode must be 6 digits" }) pincode?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(60) state?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(PHONE_REGEX) phone?: string;
  @ApiPropertyOptional({ enum: ["PREPAID", "COD", "PARTIAL_COD"] }) @IsOptional() @IsIn(["PREPAID", "COD", "PARTIAL_COD"]) paymentMethod?: "PREPAID" | "COD" | "PARTIAL_COD";
  @ApiPropertyOptional({ enum: ["STANDARD", "EXPRESS"] }) @IsOptional() @IsIn(["STANDARD", "EXPRESS"]) deliverySpeed?: "STANDARD" | "EXPRESS";
  @ApiPropertyOptional({ description: "Use NutroPact Cash (logged-in customers). Priced server-side: promo first, each balance within its per-order cap" }) @IsOptional() @IsBoolean() useWallet?: boolean;
  @ApiPropertyOptional({ description: "Use at most this much NutroPact Cash (paise); default: as much as allowed" }) @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(100_000_000) walletMaxPaise?: number;
}
