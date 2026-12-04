import { ApiProperty } from "@nestjs/swagger";
import { IsInt, IsNotEmpty, IsString, Min } from "class-validator";

export class ReorderItemDto {
  @ApiProperty() @IsString() @IsNotEmpty()
  id!: string;

  @ApiProperty({ minimum: 0 }) @IsInt() @Min(0)
  sortOrder!: number;
}
