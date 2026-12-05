import { ApiProperty } from "@nestjs/swagger";
import { IsIn, IsNotEmpty, IsString, MaxLength } from "class-validator";

export class DeviceTokenDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(1000) token!: string;
  @ApiProperty({ enum: ["ios", "android", "web"] }) @IsIn(["ios", "android", "web"]) platform!: "ios" | "android" | "web";
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(200) deviceId!: string;
}
