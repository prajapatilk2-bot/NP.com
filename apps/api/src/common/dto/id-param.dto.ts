import { ApiProperty } from "@nestjs/swagger";
import { IsNotEmpty, IsString, MaxLength } from "class-validator";

export class IdParamDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(64)
  id!: string;
}
