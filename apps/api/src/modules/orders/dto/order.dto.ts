import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Transform, Type } from "class-transformer";
import { IsDate, IsEmail, IsEnum, IsNotEmpty, IsOptional, IsString, Matches, MaxLength, ValidateNested } from "class-validator";
import { FulfillmentStatus, OrderStatus, PaymentStatus } from "@nutropact/database";
import { AddressDto, PHONE_REGEX } from "../../../common/dto/address.dto";
import { PaginationDto } from "../../../common/dto/pagination.dto";

const lower = ({ value }: { value: unknown }) => (typeof value === "string" ? value.trim().toLowerCase() : value);

export class CreateOrderDto {
  @ApiPropertyOptional({ description: "Defaults to the caller's own cart (customer JWT or X-Guest-Token)" }) @IsOptional() @IsString() @IsNotEmpty() cartId?: string;

  @ApiPropertyOptional({ description: "Saved address id (logged-in customers). Provide this OR shippingAddress." }) @IsOptional() @IsString() shippingAddressId?: string;
  @ApiPropertyOptional({ type: AddressDto }) @IsOptional() @ValidateNested() @Type(() => AddressDto) shippingAddress?: AddressDto;
  @ApiPropertyOptional({ description: "Defaults to the shipping address when both billing fields are omitted" }) @IsOptional() @IsString() billingAddressId?: string;
  @ApiPropertyOptional({ type: AddressDto }) @IsOptional() @ValidateNested() @Type(() => AddressDto) billingAddress?: AddressDto;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) notes?: string;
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
